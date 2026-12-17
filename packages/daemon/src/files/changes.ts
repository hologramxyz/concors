import { lstat, realpath } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { MAX_CHANGED_FILES, type FileChange } from "@concors/protocol";
import { childRepositories, git, workTreeRoot } from "../projects/repositories.ts";

const STATUS_BYTES = 8 * 1024 * 1024;
const STATUS_MS = 8000;

/**
 * What differs from the last commit, staged or not, as git itself sees it: edits made in a terminal
 * or by any agent are all here, and nothing depends on what a chat reported. A folder of
 * repositories reports each one's changes.
 */
export async function projectChanges(root: string): Promise<{
  repository: boolean;
  changes: FileChange[];
  truncated: boolean;
}> {
  const repositories = (await workTreeRoot(root))
    ? [root]
    : (await childRepositories(root)).map((name) => join(root, name));
  const lists = await Promise.all(
    repositories.map(async (directory) => {
      try {
        return await repositoryChanges(root, directory);
      } catch {
        return []; // One broken repository should not hide the others' changes.
      }
    }),
  );
  const dated = await Promise.all(
    lists
      .flat()
      .slice(0, MAX_CHANGED_FILES)
      .map(async (change) => ({
        change,
        // A deleted file has no time of its own, and goes after those that do.
        modified: await lstat(join(root, change.path)).then(
          (info) => info.mtimeMs,
          () => 0,
        ),
      })),
  );
  dated.sort((a, b) => b.modified - a.modified || a.change.path.localeCompare(b.change.path));
  return {
    repository: repositories.length > 0,
    changes: dated.map(({ change }) => change),
    truncated: lists.flat().length > MAX_CHANGED_FILES,
  };
}

async function repositoryChanges(root: string, directory: string): Promise<FileChange[]> {
  const top = await workTreeRoot(directory);
  if (!top) return [];
  // Git names files from the repository's top, which may be above the project's folder.
  const base = await realpath(top);
  const output = await git(
    directory,
    ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "."],
    STATUS_BYTES,
    STATUS_MS,
  );
  return parseStatus(output).flatMap(({ path, change }) => {
    const place = relative(root, join(base, path)).split(sep).join("/");
    return place.startsWith("../") ? [] : [{ path: place, change }];
  });
}

const CONFLICTS = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/** `git status --porcelain=v1 -z`: "XY path", and for a rename the old path as the next entry. */
export function parseStatus(output: string): FileChange[] {
  const changes: FileChange[] = [];
  const parts = output.split("\0");
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index] ?? "";
    if (part.length < 4) continue;
    const state = part.slice(0, 2);
    const path = part.slice(3);
    if (state.includes("R") || state.includes("C")) {
      const from = parts[++index];
      if (from && state.includes("R")) changes.push({ path: from, change: "deleted" });
    }
    // A repository inside this one is listed as a folder; it is not a file to open.
    if (path.endsWith("/")) continue;
    changes.push({
      path,
      change: CONFLICTS.has(state)
        ? "conflicted"
        : state[1] === "D" || state === "D "
          ? "deleted"
          : state === "??" || /[ARC]/.test(state)
            ? "added"
            : "modified",
    });
  }
  return changes;
}
