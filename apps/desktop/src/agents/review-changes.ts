import { isSecretPath, type SessionChangeFile, type SessionChanges } from "@concors/protocol";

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
 * The branch Open PR offers: the pull request's branch when some of these files were sent in one
 * already (sending more adds to it), else the folder's own branch unless that is the default one
 * (or none), which a pull request cannot come from; then a new one named after the title.
 */
export function pullRequestBranch(
  changes: Pick<SessionChanges, "branch" | "defaultBranch"> & {
    files?: readonly Pick<SessionChangeFile, "pullRequest">[];
  },
  title: string,
): { branch: string; isNew: boolean } {
  const sent = changes.files?.find((file) => file.pullRequest)?.pullRequest;
  if (sent) return { branch: sent.branch, isNew: false };
  const current = changes.branch;
  return onDefaultBranch(changes)
    ? { branch: branchFromTitle(title), isNew: true }
    : { branch: current ?? "", isNew: false };
}

/** Whether the folder is on the default branch, or on none; then Open PR leaves it alone. */
export function onDefaultBranch(changes: Pick<SessionChanges, "branch" | "defaultBranch">) {
  const current = changes.branch;
  return (
    !current ||
    current === changes.defaultBranch ||
    // Unknown default: the usual names are not branches to open a pull request from.
    (!changes.defaultBranch && ["main", "master", "trunk", "develop"].includes(current))
  );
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

/**
 * Whether a file's lines are kept from this person: a secret file with line changes but no diff,
 * which only Admins are sent.
 */
export function diffKeptForAdmins(
  file: Pick<SessionChangeFile, "path" | "from" | "diff" | "added" | "removed" | "binary">,
): boolean {
  return (
    !file.binary &&
    !file.diff &&
    file.added + file.removed > 0 &&
    (isSecretPath(file.path) || (!!file.from && isSecretPath(file.from)))
  );
}
