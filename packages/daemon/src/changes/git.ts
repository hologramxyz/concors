import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readlink, rm, stat, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_CHANGE_DIFF, type SessionChangeFile } from "@concors/protocol";
import { diffLines } from "diff";
import { decode, encodingExists } from "iconv-lite";
import { gitEnvironment } from "../projects/repositories.ts";

/**
 * Git as change tracking reads it: which files in a checkout differ from its last commit, by how
 * many lines, and their diffs. Renames are reported as a deletion and an addition (`--no-renames`)
 * so every path is one file a session can own. Parsing is pure and tested apart from Git.
 */
export type GitRun = (
  cwd: string,
  args: string[],
  options?: {
    timeout?: number;
    maxBuffer?: number;
    env?: NodeJS.ProcessEnv;
    input?: string;
    encoding?: "latin1";
  },
) => Promise<string>;

export const runGit: GitRun = (cwd, args, options = {}) =>
  new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      ["-C", cwd, ...args],
      {
        encoding: options.encoding ?? "utf8",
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
    if (options.input !== undefined) {
      child.stdin?.on("error", reject);
      child.stdin?.end(options.input);
    }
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
    if (code === "??" && result.has(path)) continue;
    if (code === "UD" || code === "DU") {
      result.set(path, "modified");
      continue;
    }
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
  const names = [...paths.keys()];
  for (let i = 0; i < names.length; i += 200) {
    const chunk = names.slice(i, i + 200);
    // On Windows, Git's mmap of a worktree file can prevent an editor from truncating it.
    const blobs = await committedBlobs(root, base, chunk, run);
    const { modes, autoCrlf } = await lineAttributes(root, chunk, run);
    for (const path of chunk) {
      const prior = blobs.get(path);
      if (prior === undefined) continue;
      if (prior === UNCOUNTED_CONTENT) {
        counts.set(path, { added: 0, removed: 0, binary: true });
        continue;
      }
      const status = paths.get(path);
      const mode = modes.get(path);
      let current =
        status === "deleted"
          ? null
          : await worktreeBytes(join(root, path), prior !== null, mode?.["working-tree-encoding"]);
      if (current === DIRECTORY) {
        current = await worktreeGitlink(root, path, run).catch(() => undefined);
        if (current === null) continue;
      }
      if (current === undefined) continue;
      if (current === UNCOUNTED_CONTENT) {
        counts.set(path, { added: 0, removed: 0, binary: true });
        continue;
      }
      if (prior === null && current === null && status !== "added") continue;
      if (prior !== null && current?.includes("\r\n") && !isBinary(current)) {
        current = normalizeLineEndings(prior, current, mode, autoCrlf);
      }
      counts.set(path, countLines(prior ?? "", current ?? "", mode?.["diff"]));
    }
  }
  return counts;
}

async function committedBlobs(
  root: string,
  base: string,
  paths: readonly string[],
  run: GitRun,
): Promise<Map<string, string | null | typeof UNCOUNTED_CONTENT>> {
  const blobs = new Map<string, string | null | typeof UNCOUNTED_CONTENT>();
  if (base === EMPTY_TREE) return new Map(paths.map((path) => [path, null]));
  const entries = await readBlobBatch(root, base, paths, run, false);
  const missing = [...entries].filter(([, entry]) => entry === null).map(([path]) => path);
  const links = await committedGitlinks(root, base, missing, run);
  let batch: string[] = [];
  let size = 0;
  for (const [path, entry] of entries) {
    if (!entry) {
      blobs.set(path, links.get(path) ?? null);
      continue;
    }
    if (entry.size > NEW_FILE_READ) {
      blobs.set(path, UNCOUNTED_CONTENT);
      continue;
    }
    if (size + entry.size > 6 * NEW_FILE_READ) {
      for (const [name, blob] of await readBlobBatch(root, base, batch, run, true))
        blobs.set(name, blob?.bytes ?? null);
      batch = [];
      size = 0;
    }
    batch.push(path);
    size += entry.size;
  }
  if (batch.length)
    for (const [name, blob] of await readBlobBatch(root, base, batch, run, true))
      blobs.set(name, blob?.bytes ?? null);
  return blobs;
}

async function committedGitlinks(root: string, base: string, paths: string[], run: GitRun) {
  const links = new Map<string, string>();
  if (!paths.length) return links;
  // A superproject may not have the submodule commit object, but the tree has its ID.
  const output = await run(root, [
    "ls-tree",
    "-z",
    "--full-tree",
    base,
    "--",
    ...paths.map(literal),
  ]);
  for (const record of output.split("\0")) {
    const match = /^160000 commit ([a-f0-9]+)\t(.+)$/s.exec(record);
    if (match?.[1] && match[2]) links.set(match[2], gitlinkText(match[1]));
  }
  return links;
}

const gitlinkText = (revision: string) => `Subproject commit ${revision}\n`;

async function worktreeGitlink(root: string, path: string, run: GitRun): Promise<string | null> {
  const index = await run(root, ["ls-files", "--stage", "-z", "--", literal(path)]);
  const staged = /^160000 ([a-f0-9]+) 0\t/.exec(index)?.[1];
  if (!staged) return null;
  // When the checkout is uninitialized, rev-parse finds the parent repository instead.
  const [prefix, revision] = (
    await run(join(root, path), ["rev-parse", "--show-prefix", "HEAD"])
  ).split(/\r?\n/);
  return gitlinkText(prefix === "" && revision ? revision : staged);
}

async function readBlobBatch(
  root: string,
  base: string,
  paths: readonly string[],
  run: GitRun,
  contents: boolean,
) {
  const batch = contents ? "--batch" : "--batch-check";
  const output = await run(root, ["cat-file", `${batch}=%(objecttype) %(objectsize)`, "-z"], {
    input: paths.map((path) => `${base}:${path}\0`).join(""),
    encoding: "latin1",
  });
  let offset = 0;
  const entries = new Map<string, { size: number; bytes?: string } | null>();
  for (const path of paths) {
    const missing = Buffer.from(`${base}:${path} missing\n`).toString("latin1");
    if (output.startsWith(missing, offset)) {
      offset += missing.length;
      entries.set(path, null);
      continue;
    }
    const end = output.indexOf("\n", offset);
    if (end === -1) throw new Error("Incomplete Git object header");
    const header = output.slice(offset, end);
    offset = end + 1;
    if (/^[a-f0-9]+ submodule$/.test(header)) {
      entries.set(path, null);
      continue;
    }
    const match = /^(\w+) (\d+)$/.exec(header);
    const size = Number(match?.[2]);
    if (!Number.isSafeInteger(size) || (contents && output[offset + size] !== "\n"))
      throw new Error("Incomplete Git object");
    if (match?.[1] === "blob") {
      entries.set(path, {
        size,
        ...(contents ? { bytes: output.slice(offset, offset + size) } : {}),
      });
    } else entries.set(path, null);
    if (contents) offset += size + 1;
  }
  return entries;
}

const BINARY_PROBE_BYTES = 8_000;
const UNCOUNTED_CONTENT = Symbol("uncounted file content");
const DIRECTORY = Symbol("worktree directory");

async function worktreeBytes(
  file: string,
  tracked: boolean,
  encoding: string | undefined,
): Promise<string | null | undefined | typeof UNCOUNTED_CONTENT | typeof DIRECTORY> {
  try {
    const info = await lstat(file);
    if (info.isSymbolicLink())
      return (await readlink(file, { encoding: "buffer" })).toString("latin1");
    if (info.isDirectory()) return DIRECTORY;
    return await withRegularFile(file, async (handle, size) => {
      const encoded = encoding && encoding !== "set" && encoding !== "unset";
      if (size > NEW_FILE_READ) {
        if (tracked || encoded) return UNCOUNTED_CONTENT;
        const probe = await readPrefix(handle, BINARY_PROBE_BYTES);
        if (probe.includes(0)) return probe.toString("latin1");
      }
      const bytes = await readPrefix(handle, Math.min(size, NEW_FILE_READ));
      if (!encoded) return bytes.toString("latin1");
      if (!encodingExists(encoding)) return UNCOUNTED_CONTENT;
      return Buffer.from(decode(bytes, encoding), "utf8").toString("latin1");
    });
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    return undefined;
  }
}

type LineAttributes = Record<string, string>;

async function lineAttributes(root: string, paths: readonly string[], run: GitRun) {
  const [config, attributes] = await Promise.all([
    run(root, ["config", "--get", "core.autocrlf"]).catch(() => ""),
    run(root, ["check-attr", "-z", "--stdin", "text", "eol", "working-tree-encoding", "diff"], {
      input: paths.join("\0") + "\0",
    }),
  ]);
  const autoCrlf = /^(true|input|yes|on|1)$/i.test(config.trim());
  const values = attributes.split("\0");
  const modes = new Map<string, LineAttributes>();
  for (let i = 0; i + 2 < values.length; i += 3) {
    const [path, name, value] = values.slice(i, i + 3);
    if (!path || !name || !value || value === "unspecified") continue;
    const mode = modes.get(path) ?? {};
    mode[name] = value;
    modes.set(path, mode);
  }
  return { modes, autoCrlf };
}

function normalizeLineEndings(
  prior: string,
  current: string,
  mode: LineAttributes | undefined,
  autoCrlf: boolean,
) {
  if (mode?.["text"] === "unset") return current;
  const forced =
    mode?.["text"] === "set" ||
    (mode?.["text"] !== "auto" && (mode?.["eol"] === "lf" || mode?.["eol"] === "crlf"));
  const auto = autoCrlf || mode?.["text"] === "auto";
  return forced || (auto && !prior.includes("\r\n") && !/\r(?!\n)/.test(current))
    ? current.replaceAll("\r\n", "\n")
    : current;
}

const isBinary = (bytes: string) => bytes.slice(0, BINARY_PROBE_BYTES).includes("\0");

function countLines(prior: string, current: string, diff: string | undefined): LineCounts {
  const counts = { added: 0, removed: 0, binary: false };
  if (prior === current) return counts;
  if (diff === "unset" || (diff !== "set" && (isBinary(prior) || isBinary(current))))
    return { ...counts, binary: true };
  const changes = diffLines(prior, current, { timeout: 100 });
  if (!changes) return { ...counts, binary: true };
  for (const change of changes) {
    if (change.added) counts.added += change.count;
    if (change.removed) counts.removed += change.count;
  }
  return counts;
}

/** The maximum text read from a file for line counts or an untracked diff. */
const NEW_FILE_READ = 1024 * 1024;

async function withRegularFile<T>(
  file: string,
  read: (handle: FileHandle, size: number) => Promise<T>,
): Promise<T | null> {
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    return info.isFile() ? await read(handle, info.size) : null;
  } finally {
    await handle.close();
  }
}

async function readPrefix(handle: FileHandle, size: number): Promise<Buffer> {
  const buffer = Buffer.alloc(size);
  const { bytesRead } = await handle.read(buffer, 0, size, 0);
  return buffer.subarray(0, bytesRead);
}

async function readStart(file: string): Promise<{ text: string; binary: boolean; cut: boolean }> {
  return (
    (await withRegularFile(file, async (handle, size) => {
      const bytes = await readPrefix(handle, Math.min(size, NEW_FILE_READ));
      return { text: bytes.toString("utf8"), binary: bytes.includes(0), cut: size > bytes.length };
    })) ?? { text: "", binary: false, cut: false }
  );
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
        [
          "-c",
          "diff.autoRefreshIndex=true",
          "diff",
          "--name-only",
          "--no-renames",
          "--no-ext-diff",
          "-z",
          "--",
          ...chunk,
        ],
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
