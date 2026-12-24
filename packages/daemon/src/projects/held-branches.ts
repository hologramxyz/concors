import { normalize } from "node:path";
import { git } from "./repositories.ts";

/**
 * Which branches a project's folder holds, so a repository's pull requests can be told apart
 * between the projects that share it. Read from Git alone; it never asks GitHub.
 *
 * Worktrees of one clone share every branch, so branch names by themselves would give each of them
 * every pull request. A linked worktree holds only the branch checked out in it, and the clone it
 * came from holds the rest, less those checked out in a worktree that is a project of its own.
 */
export interface Checkout {
  /** The work tree's root, as Git names it. */
  readonly root: string;
  /** A linked worktree (`git worktree add`), not the clone itself. */
  readonly linked: boolean;
  /** Every local branch of the clone, with the work tree it is checked out in, if any. */
  readonly branches: readonly { readonly name: string; readonly worktree: string }[];
}

export async function readCheckout(directory: string): Promise<Checkout | null> {
  try {
    const [paths, refs] = await Promise.all([
      git(directory, ["rev-parse", "--show-toplevel", "--absolute-git-dir"], 16_384),
      git(
        directory,
        ["for-each-ref", "--format=%(refname:lstrip=2)%00%(worktreepath)", "refs/heads"],
        4 * 1024 * 1024,
      ),
    ]);
    const [root = "", gitDirectory = ""] = paths.split(/\r?\n/);
    return {
      root: normalize(root),
      // A submodule's Git directory is elsewhere too, under modules rather than worktrees.
      linked: /[\\/]worktrees[\\/][^\\/]+$/.test(gitDirectory.trim()),
      branches: refs.split(/\r?\n/).flatMap((line) => {
        const [name, worktree = ""] = line.split("\0");
        return name ? [{ name, worktree: worktree ? normalize(worktree) : "" }] : [];
      }),
    };
  } catch {
    // Not knowing is not an error worth showing: its pull requests are listed without a project.
    return null;
  }
}

/** `projects`: the work trees that are open as projects themselves. */
export function heldBranches(checkout: Checkout, projects: ReadonlySet<string>): Set<string> {
  return new Set(
    checkout.branches
      .filter(({ worktree }) =>
        checkout.linked
          ? worktree === checkout.root
          : worktree === checkout.root || !projects.has(worktree),
      )
      .map(({ name }) => name),
  );
}
