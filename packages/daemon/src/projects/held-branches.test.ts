import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { PullRequest, PullRequestState } from "@concors/protocol";
import { GitHubCredentials } from "../github/credentials.ts";
import type { GitHubRepository } from "../github/remotes.ts";
import { WorkspaceStore } from "../workspace/store.ts";
import { heldBranches, readCheckout } from "./held-branches.ts";
import { WorkspacePullRequests } from "./pull-requests.ts";

let directory: string, store: WorkspaceStore;
beforeEach(() => {
  directory = realpathSync.native(mkdtempSync(join(tmpdir(), "concors-held-")));
  store = new WorkspaceStore();
});
afterEach(() => {
  store.close();
  rmSync(directory, { recursive: true, force: true });
});
const git = (path: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-C", path, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    { stdio: "ignore" },
  );
/** A clone of hologram/`name` on main, with these other branches. */
const clone = (path: string, branches: string[], name = "app") => {
  mkdirSync(path, { recursive: true });
  git(path, "init", "--quiet", "--initial-branch=main");
  git(path, "remote", "add", "origin", `https://github.com/hologram/${name}.git`);
  git(path, "commit", "--quiet", "--allow-empty", "--no-gpg-sign", "-m", "first");
  for (const branch of branches) git(path, "branch", branch);
  return path;
};
const open = (path: string) => {
  const projectId = randomUUID();
  store.execute({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: store.snapshot().epoch,
    operation: { kind: "project.add", projectId, name: path, directory: path },
  });
  return projectId;
};
/** Pull requests 1, 2, 3… for these branches, and what each project holds of them, in order. */
const held = async (
  branches: string[],
  projects: string[],
  { traceable, state = "open" }: { traceable?: number[]; state?: PullRequestState } = {},
) => {
  const pullRequests = branches.map((branch, index): PullRequest => ({
    number: index + 1,
    title: branch,
    url: `https://github.com/hologram/app/pull/${index + 1}`,
    author: null,
    mine: false,
    draft: false,
    branch,
    createdAt: "",
    updatedAt: "",
    review: null,
    checks: null,
  }));
  const service = new WorkspacePullRequests(
    store,
    new GitHubCredentials(async () => "token"),
    async (_token: string, repositories: readonly GitHubRepository[]) => ({
      viewer: null,
      repositories: repositories.map(({ owner, name }) => ({
        name: `${owner}/${name}`,
        url: `https://github.com/${owner}/${name}`,
        openCount: pullRequests.length,
        pullRequests: name === "app" ? pullRequests : [],
        ...(traceable ? { traceable } : {}),
        error: null,
      })),
    }),
  );
  const { outcome } = await service.request({
    type: "pull-request.request",
    requestId: randomUUID(),
    operation: {
      kind: "list",
      epoch: store.snapshot().epoch,
      projects: projects.map((projectId) => ({ projectId })),
      state,
    },
  });
  if (outcome.status !== "listed") throw new Error(outcome.status);
  return outcome.workspaces.map(
    (item) => item.repositories.find((r) => r.name.endsWith("/app"))?.held,
  );
};

it("gives two clones of one repository only the pull requests whose branch each has", async () => {
  const first = open(clone(join(directory, "first"), ["fix/one", "shared"]));
  const second = open(clone(join(directory, "second"), ["feature/two", "shared"]));
  expect(await held(["fix/one", "feature/two", "shared", "elsewhere"], [first, second])).toEqual([
    [1, 3],
    [2, 3],
  ]);
});

it("gives a worktree its own branch alone, and its clone the rest", async () => {
  const root = clone(join(directory, "app"), ["fix/one", "fix/two", "fix/three"]);
  git(root, "worktree", "add", "--quiet", join(directory, "tree"), "fix/one");
  git(root, "worktree", "add", "--quiet", join(directory, "closed"), "fix/two");
  const branches = ["fix/one", "fix/two", "fix/three"];
  const main = open(root);
  // A worktree nobody opened is still the work of the clone it came from.
  expect(await held(branches, [main])).toEqual([[1, 2, 3]]);
  const tree = open(join(directory, "tree"));
  expect(await held(branches, [main, tree])).toEqual([[2, 3], [1]]);
});

it("gives a repository opened as a project to it, not also to the folder around it", async () => {
  const folder = join(directory, "hologram");
  const app = clone(join(folder, "app"), ["fix/one"]);
  clone(join(folder, "copy"), ["fix/two"]);
  const around = open(folder);
  expect(await held(["fix/one", "fix/two"], [around])).toEqual([[1, 2]]);
  expect(await held(["fix/one", "fix/two"], [around, open(app)])).toEqual([[2], [1]]);
});

it("holds nothing for untraceable branches, and does not say for merged ones", async () => {
  const project = open(clone(join(directory, "app"), ["fix/one"]));
  expect(await held(["fix/one", "main"], [project], { traceable: [] })).toEqual([[]]);
  expect(await held(["fix/one"], [project], { state: "merged" })).toEqual([undefined]);
});

it("reads a new repository and a detached one, and nothing from an ordinary folder", async () => {
  const empty = join(directory, "empty");
  mkdirSync(empty);
  expect(await readCheckout(empty)).toBeNull();
  git(empty, "init", "--quiet");
  expect(await readCheckout(empty)).toMatchObject({ root: empty, linked: false, branches: [] });
  const app = clone(join(directory, "app"), ["fix/one"]);
  git(app, "worktree", "add", "--quiet", "--detach", join(directory, "tree"));
  const tree = await readCheckout(join(directory, "tree"));
  expect(tree).toMatchObject({ linked: true });
  expect(tree && [...heldBranches(tree, new Set())]).toEqual([]);
});
