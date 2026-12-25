import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, lstat, mkdir, rm, stat, utimes } from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";
import { GitFailure, runGit } from "./run.ts";

/**
 * The work tree as one Git tree, untracked files included, without touching the repository: the
 * index is a copy, and new objects are written to a folder of the daemon's that only borrows the
 * repository's objects. Two snapshots, or a snapshot and a commit, then compare like any two trees.
 */
export interface Snapshot {
  readonly tree: string;
  /** Untracked files too large to copy, or that cannot be read; they are listed but not read. */
  readonly large: readonly string[];
}

/** A new file larger than this is named in a review but not copied or diffed. */
export const MAX_UNTRACKED_BYTES = 5 * 1024 * 1024;
const MAX_UNTRACKED_FILES = 20_000;
const LIST_BYTES = 16 * 1024 * 1024;

/** Where a snapshot's objects go, and the stores it may read besides the repository's own. */
export interface ObjectStore {
  readonly directory: string;
  readonly alternates?: readonly string[];
}

export async function objectEnvironment(
  top: string,
  store: ObjectStore,
): Promise<Record<string, string>> {
  const own = (await runGit(top, ["rev-parse", "--git-path", "objects"])).stdout.trim();
  await mkdir(store.directory, { recursive: true, mode: 0o700 });
  // Git complains about a store that is not there, such as turn trees before any turn.
  const alternates: string[] = [];
  for (const directory of store.alternates ?? [])
    if (
      await access(directory).then(
        () => true,
        () => false,
      )
    )
      alternates.push(directory);
  return {
    GIT_OBJECT_DIRECTORY: store.directory,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: [resolve(top, own), ...alternates].join(delimiter),
  };
}

export async function snapshotWorkTree(top: string, store: ObjectStore): Promise<Snapshot> {
  const objects = await objectEnvironment(top, store);
  const index = join(store.directory, `index-${randomUUID()}`);
  const env = { ...objects, GIT_INDEX_FILE: index };
  try {
    const current = (await runGit(top, ["rev-parse", "--git-path", "index"])).stdout.trim();
    // Starting from the real index keeps its file times, so unchanged files are not read again.
    await copyIndex(resolve(top, current), index).catch(() => undefined);
    // A tracked file this user cannot read stays as it was staged; the rest is still compared.
    await runGit(top, ["add", "--update", "--ignore-errors"], { env, timeout: 60_000 }).catch(
      (error: unknown) => {
        if (!(error instanceof GitFailure && /Permission denied/.test(error.stderr))) throw error;
      },
    );
    const listed = await runGit(top, ["ls-files", "--others", "--exclude-standard", "-z"], {
      env,
      maxBuffer: LIST_BYTES,
      timeout: 30_000,
    });
    const small: string[] = [];
    const large: string[] = [];
    // A repository inside this one is listed as a folder; it is not a file to compare.
    const untracked = listed.stdout.split("\0").filter((path) => path && !path.endsWith("/"));
    for (const path of untracked.slice(0, MAX_UNTRACKED_FILES)) {
      const info = await lstat(join(top, path)).catch(() => null);
      if (!info) continue;
      const skipped =
        info.isFile() &&
        (info.size > MAX_UNTRACKED_BYTES ||
          (await access(join(top, path), constants.R_OK).then(
            () => false,
            () => true,
          )));
      if (skipped) large.push(path);
      else small.push(path);
    }
    if (small.length)
      await runGit(
        top,
        ["--literal-pathspecs", "add", "--pathspec-from-file=-", "--pathspec-file-nul"],
        { env, input: small.join("\0"), timeout: 60_000 },
      );
    const tree = (await runGit(top, ["write-tree"], { env, timeout: 30_000 })).stdout.trim();
    return { tree, large };
  } finally {
    await rm(index, { force: true });
    await rm(index + ".lock", { force: true });
  }
}

/**
 * Copies an index with its modified time. Git rereads a file whose size and time are unchanged
 * only when it was written no earlier than the index itself, so a copy stamped now would make an
 * edit of the same length, made in the instant after a commit, look like no edit at all.
 */
export async function copyIndex(from: string, to: string): Promise<void> {
  const { atime, mtimeMs } = await stat(from);
  await copyFile(from, to);
  // Never later than the original: an earlier time only makes Git reread more files.
  await utimes(to, atime, Math.floor(mtimeMs) / 1000);
}

/** The tree with nothing in it, for a repository with no commit to compare with. */
export async function emptyTree(top: string, store: ObjectStore): Promise<string> {
  const env = await objectEnvironment(top, store);
  return (await runGit(top, ["mktree"], { env })).stdout.trim();
}
