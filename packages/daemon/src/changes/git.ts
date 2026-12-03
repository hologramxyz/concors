import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_CHANGE_DIFF, type SessionChangeFile } from "@concors/protocol";
import { gitEnvironment } from "../projects/repositories.ts";

/**
 * Git as change tracking reads it: which files in a checkout differ from its last commit, by how
 * many lines, and their diffs. Renames are reported as a deletion and an addition (`--no-renames`)
 * so every path is one file a session can own. Parsing is pure and tested apart from Git.
 */
export type GitRun = (
  cwd: string,
  args: string[],
  options?: { timeout?: number; maxBuffer?: number; env?: NodeJS.ProcessEnv },
) => Promise<string>;

export const runGit: GitRun = (cwd, args, options = {}) =>
  new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-C", cwd, ...args],
      {
        timeout: options.timeout ?? 15_000,
        maxBuffer: options.maxBuffer ?? 8 * 1024 * 1024,
        windowsHide: true,
        env: {
          ...gitEnvironment(),
          // Never stop for a password or an editor: there is nobody at this terminal.
          GIT_TERMINAL_PROMPT: "0",
          GIT_ASKPASS: "",
          SSH_ASKPASS: "",
          GCM_INTERACTIVE: "never",
          GIT_EDITOR: "true",
          ...options.env,
        },
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const message = String(stderr || error.message)
          .split("\n")
          .map((line) => line.replace(/^(fatal|error|hint): /, "").trim())
          .filter(Boolean)
          .slice(0, 6)
          .join("\n");
        reject(new Error(message || "Git failed"));
      },
    );
  });

export type GitStatus = "modified" | "added" | "deleted";

/** `git status --porcelain=v1 -z --no-renames`: each changed or untracked path and what happened. */
export function parseStatus(output: string): Map<string, GitStatus> {
  const result = new Map<string, GitStatus>();
  for (const entry of output.split("\0")) {
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    const path = entry.slice(3);
    if (code === "!!") continue;
    result.set(
      path,
      code === "??" || code.includes("A") ? "added" : code.includes("D") ? "deleted" : "modified",
    );
  }
  return result;
}

export interface LineCounts {
  added: number;
  removed: number;
  binary: boolean;
}

/** `git diff --numstat -z --no-renames`: lines added and removed per path; "-" marks binary. */
export function parseNumstat(output: string): Map<string, LineCounts> {
  const result = new Map<string, LineCounts>();
  for (const entry of output.split("\0")) {
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/s.exec(entry.replace(/^\n/, ""));
    if (!match) continue;
    const [, added = "0", removed = "0", path = ""] = match;
    result.set(path, {
      added: added === "-" ? 0 : Number(added),
      removed: removed === "-" ? 0 : Number(removed),
      binary: added === "-",
    });
  }
  return result;
}

/** A unified diff without Git's header lines, starting at its first hunk. */
export function diffBody(patch: string): string {
  const start = patch.indexOf("\n@@");
  if (patch.startsWith("@@")) return patch.trimEnd();
  return start === -1 ? "" : patch.slice(start + 1).trimEnd();
}

/** Git's empty tree, the base for a repository without a first commit. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

export async function headOrEmpty(root: string, run: GitRun = runGit): Promise<string> {
  try {
    return (await run(root, ["rev-parse", "--verify", "--quiet", "HEAD"])).trim() || EMPTY_TREE;
  } catch {
    return EMPTY_TREE;
  }
}

/** The changed and untracked files of a checkout, relative to its top folder. */
export async function checkoutStatus(
  root: string,
  run: GitRun = runGit,
): Promise<Map<string, GitStatus>> {
  return parseStatus(
    await run(root, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], {
      env: { GIT_OPTIONAL_LOCKS: "0" },
    }),
  );
}

/** Line counts for `paths`, against the last commit; untracked files count every line as added. */
export async function lineCounts(
  root: string,
  paths: ReadonlyMap<string, GitStatus>,
  run: GitRun = runGit,
): Promise<Map<string, LineCounts>> {
  const counts = new Map<string, LineCounts>();
  if (!paths.size) return counts;
  const base = await headOrEmpty(root, run);
  const tracked = [...paths.keys()];
  for (let i = 0; i < tracked.length; i += 200) {
    const chunk = tracked.slice(i, i + 200);
    const output = await run(root, [
      "diff",
      base,
      "--numstat",
      "-z",
      "--no-renames",
      "--no-ext-diff",
      "--",
      ...chunk.map(literal),
    ]);
    for (const [path, count] of parseNumstat(output)) counts.set(path, count);
  }
  // Untracked files are not in the diff; their lines are all new.
  await Promise.all(
    [...paths]
      .filter(([path, status]) => status === "added" && !counts.has(path))
      .map(async ([path]) => counts.set(path, await newFileCounts(join(root, path)))),
  );
  return counts;
}

/** Reads at most this much of an untracked file to count or show its lines. */
const NEW_FILE_READ = 1024 * 1024;

async function readStart(file: string): Promise<{ text: string; binary: boolean; cut: boolean }> {
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile()) return { text: "", binary: false, cut: false };
    const buffer = Buffer.alloc(NEW_FILE_READ);
    const { bytesRead } = await handle.read(buffer, 0, NEW_FILE_READ, 0);
    const bytes = buffer.subarray(0, bytesRead);
    return { text: bytes.toString("utf8"), binary: bytes.includes(0), cut: info.size > bytesRead };
  } finally {
    await handle.close();
  }
}

async function newFileCounts(file: string): Promise<LineCounts> {
  try {
    const { text, binary } = await readStart(file);
    if (binary) return { added: 0, removed: 0, binary: true };
    const lines = text.length ? text.split("\n").length - (text.endsWith("\n") ? 1 : 0) : 0;
    return { added: lines, removed: 0, binary: false };
  } catch {
    return { added: 0, removed: 0, binary: false };
  }
}

/** One file's diff against the last commit, cut to the protocol's limit. */
export async function fileDiff(
  root: string,
  path: string,
  status: GitStatus,
  run: GitRun = runGit,
): Promise<Pick<SessionChangeFile, "diff" | "truncated" | "binary">> {
  let body: string;
  let binary: boolean;
  let cut = false;
  const tracked = await run(root, ["ls-files", "--error-unmatch", "--", literal(path)]).then(
    () => true,
    () => false,
  );
  if (status === "added" && !tracked) {
    const read = await readStart(join(root, path)).catch(() => null);
    binary = !!read?.binary;
    cut = !!read?.cut;
    const lines = read && !binary ? read.text.replace(/\n$/, "").split("\n") : [];
    body = lines.length && read?.text ? `@@ -0,0 +1,${lines.length} @@\n+${lines.join("\n+")}` : "";
  } else {
    const output = await run(root, [
      "diff",
      await headOrEmpty(root, run),
      "--no-color",
      "--no-ext-diff",
      "--no-renames",
      "-U3",
      "--",
      literal(path),
    ]);
    binary = /^Binary files /m.test(output);
    body = diffBody(output);
  }
  if (body.length > MAX_CHANGE_DIFF) {
    body = body.slice(0, body.lastIndexOf("\n", MAX_CHANGE_DIFF) + 1 || MAX_CHANGE_DIFF);
    cut = true;
  }
  return { diff: body, ...(cut ? { truncated: true } : {}), ...(binary ? { binary: true } : {}) };
}

/** Pathspecs taken literally, so a file named `*.ts` or `:x` is that file only. */
export const literal = (path: string) => `:(literal)${path}`;

/** What a file looked like when a turn began, to tell later whether a command changed it. */
export async function fingerprint(
  root: string,
  path: string,
): Promise<{ print: string; modified: number }> {
  try {
    const info = await stat(join(root, path));
    return { print: `${info.size}:${info.mtimeMs}`, modified: info.mtimeMs };
  } catch {
    return { print: "missing", modified: 0 };
  }
}

/**
 * A commit of `paths` as they are in the folder, on top of `parent`, built in a temporary index:
 * the folder, its real index and HEAD are never touched, so other chats sharing the folder see
 * nothing happen. Returns the new commit; no branch points at it yet. Commit hooks do not run, as
 * they would only for a commit made in the folder.
 */
export async function commitBehind(
  root: string,
  paths: readonly string[],
  message: string,
  parent: string,
  run: GitRun = runGit,
): Promise<string> {
  return withTemporaryIndex(root, parent, run, async (env) => {
    // Plain paths, not pathspecs: update-index takes each as the file it names.
    await run(root, ["update-index", "--add", "--remove", "--", ...paths], { env });
    const tree = (await run(root, ["write-tree"], { env })).trim();
    const before = (await run(root, ["rev-parse", `${parent}^{tree}`])).trim();
    if (tree === before) throw new Error("These files have no changes to send");
    return (await run(root, ["commit-tree", tree, "-p", parent, "-m", message], { env })).trim();
  });
}

/** Compares exactly what Commit would stage, including untracked files and deletions. */
export async function changesSincePublication(
  root: string,
  paths: readonly string[],
  revision: string,
  run: GitRun,
): Promise<Set<string>> {
  return withTemporaryIndex(root, revision, run, async (env) => {
    const changed = new Set<string>();
    for (let i = 0; i < paths.length; i += 200) {
      const chunk = paths.slice(i, i + 200).map(literal);
      const tracked = await run(
        root,
        ["diff", "--name-only", "--no-renames", "--no-ext-diff", "-z", "--", ...chunk],
        { env },
      );
      const added = await run(root, ["ls-files", "--others", "-z", "--", ...chunk], { env });
      for (const path of (tracked + added).split("\0")) if (path) changed.add(path);
    }
    return changed;
  });
}

async function withTemporaryIndex<T>(
  root: string,
  revision: string,
  run: GitRun,
  use: (env: NodeJS.ProcessEnv) => Promise<T>,
): Promise<T> {
  const env = { GIT_INDEX_FILE: join(tmpdir(), `concors-index-${randomUUID()}`) };
  try {
    await run(root, ["read-tree", revision], { env });
    return await use(env);
  } finally {
    await rm(env.GIT_INDEX_FILE, { force: true });
    await rm(`${env.GIT_INDEX_FILE}.lock`, { force: true });
  }
}
