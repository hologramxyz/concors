import { randomUUID } from "node:crypto";
import { lstat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { GitFailure, runGit, tryGit } from "./run.ts";
import { copyIndex } from "./snapshot.ts";
import { pushRemote, readGitState } from "./state.ts";

/**
 * Commit and push, as a person would in a terminal: hooks run, nothing is forced, and a refusal
 * leaves the repository as it was. What Git says is shown, with the common refusals reworded.
 */
const SLOW = 120_000;

/** A path from the repository's top that names one file and cannot be read as an option. */
function pathspec(path: string): string {
  // Only Windows writes folders with a backslash; elsewhere it is part of a file's name.
  const clean = process.platform === "win32" ? path.split("\\").join("/") : path;
  if (clean.startsWith("/") || clean.split("/").some((part) => part === ".." || part === ""))
    throw new Error("Choose files inside this repository.");
  return `:(top,literal)${clean}`;
}

export function commitError(error: unknown): string {
  if (!(error instanceof GitFailure)) return error instanceof Error ? error.message : "Git failed.";
  const output = error.stderr + error.stdout;
  if (
    /Please tell me who you are|unable to auto-detect email|auto-detection is disabled|empty ident name/i.test(
      output,
    )
  )
    return "Git has no name and email on this machine. Set user.name and user.email, then commit again.";
  if (/nothing to commit|no changes added to commit|nothing added to commit/i.test(output))
    return "There is nothing to commit.";
  if (/gpg failed to sign|failed to write commit object/i.test(output))
    return "Git could not sign the commit on this machine. Check its signing key, then commit again.";
  return error.message;
}

export function pushError(error: unknown): string {
  if (!(error instanceof GitFailure)) return error instanceof Error ? error.message : "Git failed.";
  const output = error.stderr + error.stdout;
  if (/non-fast-forward|fetch first|\[rejected\].*\(stale info\)/i.test(output))
    return "The remote branch has commits this machine does not. Pull them in a terminal, then push again.";
  if (
    /Authentication failed|could not read Username|could not read Password|Permission denied \(publickey|terminal prompts disabled|Invalid username or (password|token)/i.test(
      output,
    )
  )
    return "Git could not sign in to the remote. Check this machine's Git credentials, then push again.";
  if (
    /Repository not found|does not appear to be a git repository|Could not resolve host/i.test(
      output,
    )
  )
    return "Git could not reach the remote. Check the remote's address and this machine's connection.";
  return error.message;
}

/**
 * The chosen files Git can still stage: those on disk or in the index. A file removed or renamed
 * with Git itself is in neither, its removal is staged already, and `git add` refuses its name.
 */
async function present(
  top: string,
  paths: readonly string[],
  specs: readonly string[],
  env: Record<string, string> = {},
): Promise<string[]> {
  const listed = await runGit(top, ["ls-files", "--cached", "-z", "--", ...specs], {
    env,
    maxBuffer: 16 * 1024 * 1024,
    timeout: 30_000,
  });
  const indexed = listed.stdout.split("\0").filter(Boolean);
  const kept: string[] = [];
  for (const [position, path] of paths.entries()) {
    const spec = specs[position];
    if (!spec) continue;
    const onDisk = await lstat(join(top, path)).then(
      () => true,
      () => false,
    );
    // A folder is in the index only through the files inside it.
    if (onDisk || indexed.some((file) => file === path || file.startsWith(path + "/")))
      kept.push(spec);
  }
  return kept;
}

/**
 * Files whose staged edit is not in the work tree: staged, then put back as they were in the last
 * commit. A review shows nothing for them, so committing everything must neither commit nor
 * erase that edit. Staging goes to a copy of the index, so the real one is only read.
 */
async function stagedOnly(top: string, index: string): Promise<string[]> {
  const names = async (env: Record<string, string> = {}, paths: readonly string[] = []) =>
    (
      await runGit(
        top,
        ["diff", "--cached", "--name-only", "--no-renames", "-z", "--", ...paths.map(pathspec)],
        { env, maxBuffer: 16 * 1024 * 1024, timeout: 30_000 },
      )
    ).stdout
      .split("\0")
      .filter(Boolean);
  const staged = await names();
  if (!staged.length) return [];
  const scratch = join(tmpdir(), `concors-index-${randomUUID()}`);
  const env = { GIT_INDEX_FILE: scratch };
  try {
    await copyIndex(index, scratch);
    // A staged removal has nothing left to add, and a folder may now stand where a file was.
    const adding = await present(top, staged, staged.map(pathspec), env);
    if (adding.length) await runGit(top, ["add", "--all", "--", ...adding], { env, timeout: SLOW });
    const changed = await names(env, staged);
    return staged.filter(
      (path) => !changed.some((file) => file === path || file.startsWith(path + "/")),
    );
  } finally {
    await rm(scratch, { force: true });
    await rm(`${scratch}.lock`, { force: true });
  }
}

export async function commit(
  top: string,
  message: string,
  paths?: readonly string[],
  branch?: string,
): Promise<string> {
  const state = await readGitState(top);
  if (state.operation)
    throw new Error(`Finish the ${state.operation} in a terminal before committing.`);
  if (state.conflicted) throw new Error("Resolve the conflicted files before committing.");
  if (!state.branch && !branch)
    throw new Error("No branch is checked out. Commit to a new branch instead.");
  if (!state.uncommitted) throw new Error("There is nothing to commit.");
  const specs = paths?.map(pathspec) ?? [];
  if (branch) {
    if ((await tryGit(top, ["check-ref-format", "--branch", branch])) !== branch)
      throw new Error("That is not a valid branch name.");
    if ((await tryGit(top, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`])) !== null)
      throw new Error(`A branch named ${branch} already exists. Choose another name.`);
  }
  // A refused commit (a failing hook, no identity) must not leave its staging behind.
  const index = resolve(
    top,
    (await runGit(top, ["rev-parse", "--git-path", "index"])).stdout.trim(),
  );
  const saved = join(tmpdir(), `concors-index-${randomUUID()}`);
  const hadIndex = await copyIndex(index, saved).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      // Before the first staging there is no index; any other failure must not pass for that.
      if (error.code === "ENOENT") return false;
      throw new Error("Could not read this repository's staging area. Try again.", {
        cause: error,
      });
    },
  );
  let switched = false;
  try {
    if (branch) {
      await runGit(top, ["switch", "--create", branch]);
      switched = true;
    }
    // Everything but the edits no review showed, which stay staged as they were.
    const kept = specs.length || !hadIndex ? [] : await stagedOnly(top, index);
    const all = kept.length
      ? [":/", ...kept.map((path) => pathspec(path).replace(":(top,", ":(top,exclude,"))]
      : [];
    const staging = specs.length
      ? await present(top, paths ?? [], specs)
      : all.length
        ? all
        : [":/"];
    if (staging.length) await runGit(top, ["add", "--all", "--", ...staging], { timeout: SLOW });
    const only = specs.length ? specs : all;
    await runGit(top, ["commit", "--file=-", ...(only.length ? ["--", ...only] : [])], {
      input: message,
      timeout: SLOW,
    });
  } catch (error) {
    if (hadIndex) await copyIndex(saved, index).catch(() => undefined);
    else await rm(index, { force: true });
    // A hook can fail the switch after Git has already made it.
    if (branch && !switched)
      switched = (await tryGit(top, ["symbolic-ref", "--short", "-q", "HEAD"])) === branch;
    if (switched) {
      // Back where it was: the new branch has no commit of its own to lose.
      const back = state.branch
        ? await tryGit(top, ["symbolic-ref", "HEAD", `refs/heads/${state.branch}`])
        : state.head && (await tryGit(top, ["update-ref", "--no-deref", "HEAD", state.head]));
      if (back !== null && branch) await tryGit(top, ["branch", "--delete", "--force", branch]);
    }
    throw new Error(commitError(error), { cause: error });
  } finally {
    await rm(saved, { force: true });
  }
  return (await runGit(top, ["rev-parse", "HEAD"])).stdout.trim();
}

export async function push(top: string): Promise<void> {
  const state = await readGitState(top);
  if (!state.branch) throw new Error("No branch is checked out, so there is nothing to push.");
  if (!state.head) throw new Error("Commit something before pushing.");
  const remote = state.upstream?.remote ?? (await pushRemote(top, state.branch));
  if (!remote) throw new Error("This repository has no remote to push to.");
  const target = state.upstream?.branch ?? state.branch;
  try {
    await runGit(
      top,
      ["push", "--porcelain", "--set-upstream", remote, `HEAD:refs/heads/${target}`],
      { timeout: SLOW },
    );
  } catch (error) {
    throw new Error(pushError(error), { cause: error });
  }
}
