import type { SessionChanges } from "@concors/protocol";

/**
 * Plain decisions behind the Review changes pane, kept apart from React so they are tested alone.
 */

/** A branch name from a title: "Fix the yearly price!" → "fix-the-yearly-price". */
export function branchFromTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return slug || "concors-changes";
}

/**
 * The branch Open PR offers: the one the folder is on, unless that is the default branch (or
 * none), which a pull request cannot come from; then a new one named after the title.
 */
export function pullRequestBranch(
  changes: Pick<SessionChanges, "branch" | "defaultBranch">,
  title: string,
): { branch: string; isNew: boolean } {
  const current = changes.branch;
  const onDefault =
    !current ||
    current === changes.defaultBranch ||
    // Unknown default: the usual names are not branches to open a pull request from.
    (!changes.defaultBranch && ["main", "master", "trunk", "develop"].includes(current));
  return onDefault
    ? { branch: branchFromTitle(title), isNew: true }
    : { branch: current, isNew: false };
}

/** "+12 −3", leaving out a side with nothing to count, as the chat's edit rows do. */
export function lineStat(added: number, removed: number): { added?: string; removed?: string } {
  return {
    ...(added > 0 ? { added: `+${added}` } : {}),
    ...(removed > 0 ? { removed: `−${removed}` } : {}),
  };
}

/** The commit's first line, which also titles the pull request. */
export const firstLine = (message: string) => message.trim().split("\n")[0]?.trim() ?? "";
