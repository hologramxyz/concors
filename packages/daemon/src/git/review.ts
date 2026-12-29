import { MAX_REVIEW_FILES, MAX_REVIEW_PATCH, type GitReviewFile } from "@concors/protocol";
import { runGit } from "./run.ts";
import { objectEnvironment, type ObjectStore, type Snapshot } from "./snapshot.ts";

const LIST_BYTES = 16 * 1024 * 1024;

/**
 * `git diff --name-status -z`: "M\0path\0", and for a rename "R100\0old\0new\0". With
 * `--numstat -z`: "3\t1\tpath\0", for a rename "3\t1\t\0old\0new\0", and "-\t-\t" for a binary.
 */
export function parseTreeDiff(nameStatus: string, numstat: string): GitReviewFile[] {
  const counts = new Map<string, { additions: number; deletions: number; binary: boolean }>();
  const stats = numstat.split("\0");
  for (let index = 0; index < stats.length; index++) {
    const match = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(stats[index] ?? "");
    if (!match) continue;
    let path = match[3] ?? "";
    if (!path) {
      path = stats[index + 2] ?? "";
      index += 2;
    }
    counts.set(path, {
      additions: Number(match[1]) || 0,
      deletions: Number(match[2]) || 0,
      binary: match[1] === "-",
    });
  }
  const files: GitReviewFile[] = [];
  const names = nameStatus.split("\0");
  for (let index = 0; index + 1 < names.length; index++) {
    const state = names[index] ?? "";
    if (!/^[A-Z]\d*$/.test(state)) continue;
    const renamed = state.startsWith("R") || state.startsWith("C");
    const from = renamed ? names[++index] : undefined;
    const path = names[++index] ?? "";
    if (!path) continue;
    files.push({
      path,
      change:
        state.startsWith("R") && from
          ? "renamed"
          : state === "A" || state.startsWith("C")
            ? "added"
            : state === "D"
              ? "deleted"
              : "modified",
      ...(state.startsWith("R") && from ? { from } : {}),
      ...(counts.get(path) ?? { additions: 0, deletions: 0, binary: false }),
    });
  }
  return files;
}

/** What changed between two trees, with files the later snapshot only names added at the end. */
export async function reviewFiles(
  top: string,
  store: ObjectStore,
  before: Snapshot,
  after: Snapshot,
): Promise<{ files: GitReviewFile[]; truncated: boolean }> {
  const env = await objectEnvironment(top, store);
  const diff = (format: string) =>
    runGit(top, ["diff", format, "-z", "--find-renames", before.tree, after.tree, "--"], {
      env,
      maxBuffer: LIST_BYTES,
      timeout: 30_000,
    });
  const [names, stats] = await Promise.all([diff("--name-status"), diff("--numstat")]);
  const known = new Set(before.large);
  const files = [
    ...parseTreeDiff(names.stdout, stats.stdout),
    ...after.large
      .filter((path) => !known.has(path))
      .map((path) => ({
        path,
        change: "added" as const,
        additions: 0,
        deletions: 0,
        binary: true,
      })),
  ].sort((a, b) => a.path.localeCompare(b.path));
  return {
    files: files.slice(0, MAX_REVIEW_FILES),
    truncated: names.truncated || stats.truncated || files.length > MAX_REVIEW_FILES,
  };
}

/** One file's unified diff between two trees, with the file it was renamed from. */
export async function reviewPatch(
  top: string,
  store: ObjectStore,
  before: Snapshot,
  after: Snapshot,
  path: string,
  from?: string,
): Promise<{ patch: string; binary: boolean; truncated: boolean }> {
  if (after.large.includes(path) && !before.large.includes(path))
    return { patch: "", binary: true, truncated: false };
  const env = await objectEnvironment(top, store);
  const { stdout, truncated } = await runGit(
    top,
    [
      "--literal-pathspecs",
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--find-renames",
      before.tree,
      after.tree,
      "--",
      path,
      ...(from ? [from] : []),
    ],
    // Characters, not bytes, are what the protocol limits; a byte limit is never more of them.
    { env, maxBuffer: MAX_REVIEW_PATCH, timeout: 30_000 },
  );
  const binary = /^Binary files .* differ$/m.test(stdout) && !/^@@ /m.test(stdout);
  return { patch: binary ? "" : stdout, binary, truncated };
}
