import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GitResultSchema,
  type AgentInfo,
  type GitOperation,
  type GitResult,
} from "@concors/protocol";
import type { CreatePullRequestApi } from "../github/create-pull-request.ts";
import { GitHubCredentials } from "../github/credentials.ts";
import { GitHubAuthError } from "../github/graphql.ts";
import { WorkspaceStore } from "../workspace/store.ts";
import { parseTreeDiff } from "./review.ts";
import { runGit } from "./run.ts";
import { ChatGit, gitReviewDirectory } from "./service.ts";
import { MAX_UNTRACKED_BYTES } from "./snapshot.ts";
import { TurnSnapshots } from "./turns.ts";

// Every test runs Git itself, against repositories made for it, with no machine configuration.
let directory: string, repo: string, store: WorkspaceStore, projectId: string, service: ChatGit;
const saved = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM };
beforeAll(() => {
  process.env.GIT_CONFIG_GLOBAL = "/dev/null";
  process.env.GIT_CONFIG_NOSYSTEM = "1";
});
afterAll(() => {
  if (saved.global === undefined) delete process.env.GIT_CONFIG_GLOBAL;
  else process.env.GIT_CONFIG_GLOBAL = saved.global;
  if (saved.system === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
  else process.env.GIT_CONFIG_NOSYSTEM = saved.system;
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
const write = (path: string, content: string | Buffer, root = repo) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), content);
};
const init = (path: string) => {
  mkdirSync(path, { recursive: true });
  git(path, "init", "--quiet", "--initial-branch=main");
  git(path, "config", "user.name", "Test");
  git(path, "config", "user.email", "test@example.com");
  git(path, "config", "commit.gpgsign", "false");
};
const commitAll = (message: string, root = repo) => {
  git(root, "add", "--all");
  git(root, "commit", "--quiet", "-m", message);
};
const addProject = (folder: string) => {
  const id = randomUUID();
  store.execute({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: store.snapshot().epoch,
    operation: { kind: "project.add", projectId: id, name: "Project", directory: folder },
  });
  return id;
};
type Body<K extends GitOperation["kind"]> = Omit<
  Extract<GitOperation, { kind: K }>,
  "epoch" | "projectId" | "kind"
>;
async function ask<K extends GitOperation["kind"]>(
  kind: K,
  body: Body<K>,
  from: ChatGit = service,
): Promise<GitResult["outcome"]> {
  const result = await from.request({
    type: "git.request",
    requestId: randomUUID(),
    operation: { kind, epoch: store.snapshot().epoch, projectId, ...body } as GitOperation,
  });
  expect(GitResultSchema.safeParse(result).success).toBe(true);
  return result.outcome;
}
function expectStatus<S extends GitResult["outcome"]["status"]>(
  outcome: GitResult["outcome"],
  status: S,
): Extract<GitResult["outcome"], { status: S }> {
  if (outcome.status !== status)
    throw new Error(`Expected ${status}, got ${JSON.stringify(outcome)}`);
  return outcome as Extract<GitResult["outcome"], { status: S }>;
}
const files = async (scope: "uncommitted" | "branch" | "last-turn", sessionId?: string) =>
  expectStatus(await ask("changes", { scope, ...(sessionId ? { sessionId } : {}) }), "changes")
    .files;
const state = async () => expectStatus(await ask("status", {}), "status").state;
const turn = (id: string, at = new Date().toISOString(), folder = repo) =>
  service.turns.observe({ id, directory: folder, turnStartedAt: at } as AgentInfo);
/** What a review must leave alone: the index, the refs and the repository's objects. */
const fingerprint = () =>
  [
    git(repo, "status", "--porcelain=v1"),
    git(repo, "for-each-ref"),
    git(repo, "count-objects", "-v"),
    readFileSync(join(repo, ".git", "index")).toString("base64"),
  ].join("\n");

beforeEach(async () => {
  directory = await realpath(await mkdtemp(join(tmpdir(), "concors-git-")));
  repo = join(directory, "repo");
  init(repo);
  write("README.md", "one\ntwo\nthree\n");
  write("src/old.ts", "export const a = 1;\nexport const b = 2;\nexport const c = 3;\n");
  write("src/gone.ts", "gone\n");
  write(".gitignore", "ignored/\n");
  commitAll("Initial");
  store = new WorkspaceStore();
  projectId = addProject(repo);
  service = new ChatGit(store);
});
afterEach(async () => {
  // A turn still being recorded runs Git in the repository, which Windows then cannot remove.
  await service.close();
  store.close();
  await rm(gitReviewDirectory(store.attachmentsDirectory), { recursive: true, force: true });
  await rm(directory, { recursive: true, force: true });
});

describe("reading changes", () => {
  it("lists uncommitted edits, new, deleted and renamed files without touching the repository", async () => {
    write("README.md", "one\n2\nthree\nfour\n");
    write("src/new.ts", "new\n");
    write("ignored/secret.txt", "never listed\n");
    rmSync(join(repo, "src/gone.ts"));
    git(repo, "mv", "src/old.ts", "src/renamed.ts");
    write("image.bin", Buffer.from([0, 1, 2, 0, 255]));
    const before = fingerprint();

    expect(await files("uncommitted")).toEqual([
      { path: "image.bin", change: "added", additions: 0, deletions: 0, binary: true },
      { path: "README.md", change: "modified", additions: 2, deletions: 1, binary: false },
      { path: "src/gone.ts", change: "deleted", additions: 0, deletions: 1, binary: false },
      { path: "src/new.ts", change: "added", additions: 1, deletions: 0, binary: false },
      {
        path: "src/renamed.ts",
        change: "renamed",
        from: "src/old.ts",
        additions: 0,
        deletions: 0,
        binary: false,
      },
    ]);
    expect(fingerprint()).toBe(before);
    // Nothing is left in the daemon's folder either, once no chat has a turn to remember.
    expect(existsSync(join(gitReviewDirectory(store.attachmentsDirectory), "objects"))).toBe(false);
  });

  it("returns one file's patch, and says when a file is binary or unchanged", async () => {
    write("README.md", "one\n2\nthree\n");
    write("image.bin", Buffer.from([0, 1, 2, 0, 255]));
    const text = expectStatus(
      await ask("diff", { scope: "uncommitted", path: "README.md" }),
      "diff",
    );
    expect(text.patch).toContain("-two\n+2\n");
    expect(text).toMatchObject({ binary: false, truncated: false });
    expect(
      expectStatus(await ask("diff", { scope: "uncommitted", path: "image.bin" }), "diff"),
    ).toMatchObject({ patch: "", binary: true });
    expect(await ask("diff", { scope: "uncommitted", path: "src/old.ts" })).toEqual({
      status: "error",
      message: "This file has no changes to show any more.",
    });
  });

  it("names a large new file without reading it", async () => {
    write("big.dat", Buffer.alloc(MAX_UNTRACKED_BYTES + 1, 1));
    expect(await files("uncommitted")).toEqual([
      { path: "big.dat", change: "added", additions: 0, deletions: 0, binary: true },
    ]);
    expect(
      expectStatus(await ask("diff", { scope: "uncommitted", path: "big.dat" }), "diff").binary,
    ).toBe(true);
  });

  it("compares a branch with where it left the base branch, uncommitted work included", async () => {
    git(repo, "switch", "--quiet", "--create", "feature");
    write("committed.ts", "committed\n");
    commitAll("On the branch");
    git(repo, "switch", "--quiet", "main");
    write("main-only.ts", "main moved on\n");
    commitAll("Main moves on");
    git(repo, "switch", "--quiet", "feature");
    write("pending.ts", "pending\n");

    expect((await files("branch")).map((file) => file.path)).toEqual([
      "committed.ts",
      "pending.ts",
    ]);
    expect((await files("uncommitted")).map((file) => file.path)).toEqual(["pending.ts"]);
    expect(await state()).toMatchObject({ branch: "feature", baseBranch: "main", aheadOfBase: 1 });
  });

  it("shows only what changed since the chat's latest turn began", async () => {
    const chat = randomUUID();
    expect(await ask("changes", { scope: "last-turn", sessionId: chat })).toEqual({
      status: "no-turn",
    });
    write("before-turn.ts", "edited before the turn\n");
    const before = fingerprint();
    turn(chat);
    await service.turns.latest(chat, repo);
    expect(fingerprint()).toBe(before);
    write("README.md", "one\ntwo\nthree\nadded in the turn\n");
    write("during-turn.ts", "new in the turn\n");

    expect(await files("last-turn", chat)).toEqual([
      { path: "during-turn.ts", change: "added", additions: 1, deletions: 0, binary: false },
      { path: "README.md", change: "modified", additions: 1, deletions: 0, binary: false },
    ]);
    expect((await files("uncommitted")).map((file) => file.path)).toContain("before-turn.ts");
    expect(expectStatus(await ask("status", { sessionId: chat }), "status").state.lastTurn).toBe(
      true,
    );
    // A commit made during the turn does not hide what the turn changed.
    commitAll("Commit mid-turn");
    expect((await files("last-turn", chat)).map((file) => file.path)).toEqual([
      "during-turn.ts",
      "README.md",
    ]);
    git(repo, "reset", "--quiet", "--mixed", "HEAD~1");

    // The next turn replaces it, the turn survives a restart, and a closed chat is forgotten.
    turn(chat, new Date(Date.now() + 1000).toISOString());
    expect(await files("last-turn", chat)).toEqual([]);
    write("after-restart.ts", "x\n");
    service = new ChatGit(store);
    expect((await files("last-turn", chat)).map((file) => file.path)).toEqual(["after-restart.ts"]);
    // A deleted chat is only ever missing from the list of chats, so the list is what forgets.
    service.turns.keep(new Set([chat]));
    expect((await files("last-turn", chat)).length).toBe(1);
    service.turns.keep(new Set());
    expect(await ask("changes", { scope: "last-turn", sessionId: chat })).toEqual({
      status: "no-turn",
    });
    expect(
      await ask("changes", { scope: "last-turn", sessionId: chat }, new ChatGit(store)),
    ).toEqual({ status: "no-turn" });
  });

  it("writes nothing for a chat outside a repository, or once the daemon is closing", async () => {
    const review = gitReviewDirectory(store.attachmentsDirectory);
    const plain = join(directory, "plain");
    mkdirSync(plain);
    const outside = randomUUID();
    turn(outside, new Date().toISOString(), plain);
    await service.turns.latest(outside, plain);
    service.turns.keep(new Set());
    expect(existsSync(review)).toBe(false);

    // A daemon that is shutting down may have its folder removed under it.
    const late = randomUUID();
    turn(late);
    const closing = service.turns.close();
    turn(randomUUID());
    await closing;
    expect(existsSync(join(review, "turns.json"))).toBe(false);
    expect(await service.turns.latest(late, repo)).toBeNull();

    // A snapshot of a large repository does not hold up shutting down.
    let reached = (): void => undefined;
    const snapshotting = new Promise<void>((resolve) => (reached = resolve));
    const slow = new TurnSnapshots(review, () => {
      reached();
      return new Promise(() => undefined);
    });
    slow.observe({
      id: randomUUID(),
      directory: repo,
      turnStartedAt: "2026-01-01T00:00:00.000Z",
    } as AgentInfo);
    // Finding the repository runs Git in it, which must be over before the folder is removed.
    await snapshotting;
    const started = Date.now();
    await slow.close(50);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("sees an edit of the same length made right after a commit", async () => {
    // Git trusts a file's size and time unless it changed in the same instant as the index, so
    // a copy of the index must not look newer than the index it was copied from.
    for (let round = 0; round < 5; round++) {
      write("README.md", `round ${round} a\n`);
      commitAll(`Round ${round}`);
      write("README.md", `round ${round} b\n`);
      expect((await state()).uncommitted, `round ${round}`).toBe(1);
      expect(
        (await files("uncommitted")).map((file) => file.path),
        `round ${round}`,
      ).toEqual(["README.md"]);
    }
  });

  it("works before the first commit", async () => {
    const fresh = join(directory, "fresh");
    init(fresh);
    write("first.ts", "first\n", fresh);
    projectId = addProject(fresh);
    expect(await files("uncommitted")).toEqual([
      { path: "first.ts", change: "added", additions: 1, deletions: 0, binary: false },
    ]);
    expect(await state()).toMatchObject({ head: null, branch: "main", uncommitted: 1 });
  });
});

describe("commit", () => {
  it("commits everything, or only the chosen files", async () => {
    write("a.ts", "a\n");
    write("b.ts", "b\n");
    const one = expectStatus(
      await ask("commit", { message: "Add a", paths: ["a.ts"] }),
      "committed",
    );
    expect(git(repo, "show", "--name-only", "--format=%s", one.sha)).toBe("Add a\n\na.ts");
    expect(one.state.uncommitted).toBe(1);
    const rest = expectStatus(
      await ask("commit", { message: "Add the rest\n\nBody" }),
      "committed",
    );
    expect(git(repo, "log", "-1", "--format=%B")).toBe("Add the rest\n\nBody");
    expect(rest.state).toMatchObject({ uncommitted: 0, head: rest.sha, branch: "main" });
  });

  it("commits a chosen rename whole, staged with git mv or only moved on disk", async () => {
    write("other.ts", "left alone\n");
    git(repo, "mv", "src/old.ts", "src/moved.ts");
    expect((await files("uncommitted")).find((file) => file.path === "src/moved.ts")).toMatchObject(
      { change: "renamed", from: "src/old.ts" },
    );
    const staged = expectStatus(
      await ask("commit", { message: "Move", paths: ["src/moved.ts"] }),
      "committed",
    );
    expect(git(repo, "show", "--name-status", "--format=", staged.sha)).toBe(
      "R100\tsrc/old.ts\tsrc/moved.ts",
    );
    expect(git(repo, "status", "--porcelain=v1")).toBe("?? other.ts");

    renameSync(join(repo, "src/moved.ts"), join(repo, "src/again.ts"));
    const plain = expectStatus(
      await ask("commit", { message: "Move again", paths: ["src/again.ts", "src/moved.ts"] }),
      "committed",
    );
    expect(git(repo, "show", "--name-status", "--format=", plain.sha)).toBe(
      "R100\tsrc/moved.ts\tsrc/again.ts",
    );

    // A file deleted with git rm is already gone from the index and the disk.
    git(repo, "rm", "--quiet", "src/gone.ts");
    const removed = expectStatus(
      await ask("commit", { message: "Remove", paths: ["src/gone.ts"] }),
      "committed",
    );
    expect(git(repo, "show", "--name-status", "--format=", removed.sha)).toBe("D\tsrc/gone.ts");
  });

  it("counts a rename once, as the review lists it", async () => {
    git(repo, "mv", "src/old.ts", "src/moved.ts");
    write("new.ts", "new\n");
    expect((await files("uncommitted")).length).toBe(2);
    expect((await state()).uncommitted).toBe(2);
    // Moved on disk only, Git's status has a removal and a new file.
    git(repo, "reset", "--quiet");
    expect((await files("uncommitted")).length).toBe(2);
    expect((await state()).uncommitted).toBe(2);
    const done = expectStatus(
      await ask("commit", { message: "Move", paths: ["src/moved.ts"] }),
      "committed",
    );
    expect(done.state.uncommitted).toBe(1);
  });

  it("keeps an edit that is staged but no longer in the files, committing everything else", async () => {
    write("README.md", "staged only\n");
    write("gone.txt", "staged, then removed\n");
    git(repo, "add", "README.md", "gone.txt");
    write("README.md", "one\ntwo\nthree\n");
    rmSync(join(repo, "gone.txt"));
    write("edit.txt", "edit\n");
    expect((await files("uncommitted")).map((file) => file.path)).toEqual(["edit.txt"]);

    const done = expectStatus(await ask("commit", { message: "All" }), "committed");
    expect(git(repo, "show", "--name-only", "--format=", done.sha)).toBe("edit.txt");
    expect(git(repo, "show", ":README.md")).toBe("staged only");
    expect(git(repo, "show", ":gone.txt")).toBe("staged, then removed");
    expect(git(repo, "status", "--porcelain=v1")).toBe("MM README.md\nAD gone.txt");

    const nothing = expectStatus(await ask("commit", { message: "Again" }), "error");
    expect(nothing.message).toBe("There is nothing to commit.");
    expect(git(repo, "show", ":README.md")).toBe("staged only");
    expect(git(repo, "rev-parse", "HEAD")).toBe(done.sha);
  });
  it("commits everything after a removal and a rename made with Git", async () => {
    write("old.txt", "old\n");
    git(repo, "add", "old.txt");
    git(repo, "commit", "--quiet", "-m", "Old");
    git(repo, "mv", "old.txt", "new.txt");
    git(repo, "rm", "--quiet", "README.md");
    const done = expectStatus(await ask("commit", { message: "All" }), "committed");
    expect(git(repo, "show", "--name-status", "--format=", done.sha)).toBe(
      "D\tREADME.md\nR100\told.txt\tnew.txt",
    );
    expect(git(repo, "status", "--porcelain=v1")).toBe("");
  });

  it("commits the files of a folder that replaced a staged new file", async () => {
    write("thing", "a file\n");
    git(repo, "add", "thing");
    rmSync(join(repo, "thing"));
    write("thing/inside.txt", "inside\n");
    const done = expectStatus(await ask("commit", { message: "All" }), "committed");
    expect(git(repo, "show", "--name-only", "--format=", done.sha)).toBe("thing/inside.txt");
    expect(git(repo, "status", "--porcelain=v1")).toBe("");
  });
  it("commits the removal of a file that is now ignored and still on disk", async () => {
    write("edit.txt", "edit\n");
    write(".gitignore", "README.md\n");
    git(repo, "rm", "--quiet", "--cached", "README.md");
    const done = expectStatus(await ask("commit", { message: "All" }), "committed");
    expect(git(repo, "show", "--name-status", "--format=", done.sha)).toBe(
      "M\t.gitignore\nD\tREADME.md\nA\tedit.txt",
    );
    expect(readFileSync(join(repo, "README.md"), "utf8")).toBe("one\ntwo\nthree\n");
    expect(git(repo, "status", "--porcelain=v1")).toBe("");
  });

  it("commits just a selected ignored removal and preserves other staging", async () => {
    write(".gitignore", "README.md\n");
    git(repo, "rm", "--quiet", "--cached", "README.md");
    write("other.txt", "staged\n");
    git(repo, "add", "other.txt");
    write("other.txt", "working copy\n");
    const done = expectStatus(
      await ask("commit", { message: "Remove", paths: ["README.md"], scope: "uncommitted" }),
      "committed",
    );
    expect(git(repo, "show", "--name-status", "--format=", done.sha)).toBe("D\tREADME.md");
    expect(git(repo, "show", ":other.txt")).toBe("staged");
    expect(readFileSync(join(repo, "README.md"), "utf8")).toBe("one\ntwo\nthree\n");
    expect(readFileSync(join(repo, "other.txt"), "utf8")).toBe("working copy\n");
  });

  it("keeps a now-ignored file out of the commit while a staged edit stays behind", async () => {
    write("edit.txt", "edit\n");
    write("keep.txt", "staged only\n");
    git(repo, "add", "keep.txt");
    rmSync(join(repo, "keep.txt"));
    write(".gitignore", "README.md\n");
    git(repo, "rm", "--quiet", "--cached", "README.md");
    const done = expectStatus(await ask("commit", { message: "All" }), "committed");
    expect(git(repo, "show", "--name-status", "--format=", done.sha)).toBe(
      "M\t.gitignore\nD\tREADME.md\nA\tedit.txt",
    );
    expect(readFileSync(join(repo, "README.md"), "utf8")).toBe("one\ntwo\nthree\n");
    expect(git(repo, "status", "--porcelain=v1")).toBe("AD keep.txt");
  });

  it("commits thousands of staged or chosen files", async () => {
    const paths = Array.from(
      { length: 2000 },
      (_, index) => `${"deep-folder-name/".repeat(4)}file-with-a-long-name-${index}.txt`,
    );
    for (const path of paths) write(path, "x\n");
    git(repo, "add", "deep-folder-name");
    write("README.md", "staged only\n");
    git(repo, "add", "README.md");
    write("README.md", "one\ntwo\nthree\n");
    expect(paths.join(" ").length).toBeGreaterThan(160_000);

    const chosen = expectStatus(await ask("commit", { message: "Chosen", paths }), "committed");
    expect(git(repo, "show", "--name-only", "--format=", chosen.sha).split("\n")).toHaveLength(
      2000,
    );
    git(repo, "reset", "--quiet", "--soft", "HEAD~1");

    const all = expectStatus(await ask("commit", { message: "All" }), "committed");
    expect(git(repo, "show", "--name-only", "--format=", all.sha).split("\n")).toHaveLength(2000);
    expect(git(repo, "status", "--porcelain=v1")).toBe("MM README.md");
  }, 60_000);

  it("commits a staged file as it is on disk now", async () => {
    write("README.md", "staged\n");
    git(repo, "add", "README.md");
    write("README.md", "on disk\n");
    const done = expectStatus(await ask("commit", { message: "All" }), "committed");
    expect(git(repo, "show", `${done.sha}:README.md`)).toBe("on disk");
    expect(git(repo, "status", "--porcelain=v1")).toBe("");
  });

  describe.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "with a file this user cannot read",
    () => {
      const lock = (path: string) => chmodSync(join(repo, path), 0o000);

      it("reviews, counts and ships everything else", async () => {
        const chat = randomUUID();
        const bare = join(directory, "remote.git");
        execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", bare]);
        git(repo, "remote", "add", "origin", bare);
        write("locked.txt", "locked\n");
        lock("locked.txt");
        lock("src/gone.ts");
        turn(chat);
        await service.turns.latest(chat, repo);
        write("edit.txt", "edit\n");
        write("README.md", "changed\n");

        expect(await files("uncommitted")).toMatchObject([
          { path: "edit.txt", change: "added", additions: 1 },
          { path: "locked.txt", change: "added", binary: true },
          { path: "README.md", change: "modified" },
        ]);
        expect((await files("last-turn", chat)).map((file) => file.path)).toEqual([
          "edit.txt",
          "README.md",
        ]);
        expect((await files("branch")).length).toBe(3);
        expect((await state()).uncommitted).toBe(3);
        expectStatus(await ask("diff", { scope: "uncommitted", path: "edit.txt" }), "diff");

        const done = expectStatus(
          await ask("commit", { message: "Edit", paths: ["edit.txt"] }),
          "committed",
        );
        expect(git(repo, "show", "--name-only", "--format=", done.sha)).toBe("edit.txt");
        expect(done.state.uncommitted).toBe(2);
        expect(expectStatus(await ask("push", {}), "pushed").state.uncommitted).toBe(2);
        expect(git(bare, "rev-parse", "main")).toBe(done.sha);
      });

      it("refuses to commit everything, leaving the repository as it was", async () => {
        write("edit.txt", "edit\n");
        write("locked.txt", "locked\n");
        lock("locked.txt");
        // The staging area and the branch; Git may keep an unused copy of a file it did read.
        const kept = () =>
          [
            git(repo, "status", "--porcelain=v1"),
            git(repo, "for-each-ref"),
            readFileSync(join(repo, ".git", "index")).toString("base64"),
          ].join("\n");
        const before = kept();
        const refused = expectStatus(await ask("commit", { message: "All" }), "error");
        expect(refused.message).toContain("locked.txt");
        expect(kept()).toBe(before);
      });
    },
  );

  it("pairs a rename by the review the files were chosen in", async () => {
    const chat = randomUUID();
    const body = readFileSync(join(repo, "src/old.ts"), "utf8");
    rmSync(join(repo, "src/old.ts"));
    turn(chat);
    await service.turns.latest(chat, repo);
    write("src/new.ts", body);
    // Since the turn began this is a new file; the earlier removal was never shown with it.
    expect(await files("last-turn", chat)).toMatchObject([{ path: "src/new.ts", change: "added" }]);
    const added = expectStatus(
      await ask("commit", {
        message: "Add",
        paths: ["src/new.ts"],
        scope: "last-turn",
        sessionId: chat,
      }),
      "committed",
    );
    expect(git(repo, "show", "--name-status", "--format=", added.sha)).toBe("A\tsrc/new.ts");
    expect(git(repo, "diff", "--cached", "--name-only")).toBe("");
    expect(git(repo, "diff", "--name-status")).toBe("D\tsrc/old.ts");
  });

  it("leaves a folder that replaced a renamed file out of the commit", async () => {
    git(repo, "mv", "src/gone.ts", "src/kept.ts");
    write("src/gone.ts/inner.ts", "not chosen\n");
    expect((await files("uncommitted")).find((file) => file.path === "src/kept.ts")).toMatchObject({
      change: "renamed",
      from: "src/gone.ts",
    });
    const kept = expectStatus(
      await ask("commit", { message: "Keep", paths: ["src/kept.ts"] }),
      "committed",
    );
    expect(git(repo, "show", "--name-only", "--format=", kept.sha)).toBe("src/kept.ts");
    expect(git(repo, "status", "--porcelain=v1", "--untracked-files=all")).toContain(
      "?? src/gone.ts/inner.ts",
    );
  });

  it("commits to a new branch, leaving the old one where it was", async () => {
    const main = git(repo, "rev-parse", "HEAD");
    write("a.ts", "a\n");
    const done = expectStatus(
      await ask("commit", { message: "Add a", branch: "chat/add-a" }),
      "committed",
    );
    expect(done.state).toMatchObject({ branch: "chat/add-a", aheadOfBase: 1 });
    expect(git(repo, "rev-parse", "main")).toBe(main);
  });

  it("refuses what cannot be committed and changes nothing", async () => {
    expect(await ask("commit", { message: "Empty" })).toEqual({
      status: "error",
      message: "There is nothing to commit.",
    });
    write("a.ts", "a\n");
    const before = fingerprint();
    const refused = async (body: Body<"commit">) => {
      const outcome = expectStatus(await ask("commit", body), "error");
      expect(fingerprint()).toBe(before);
      return outcome.message;
    };
    expect(await refused({ message: "x", branch: "main" })).toMatch(/already exists/);
    expect(await refused({ message: "x", branch: "bad..name" })).toMatch(/not a valid branch/);
    expect(await refused({ message: "x", paths: ["../outside"] })).toMatch(/inside this repo/);
    expect(await refused({ message: "x", paths: ["src/old.ts"] })).toBe(
      "There is nothing to commit.",
    );
  });

  it("puts everything back when a hook refuses the commit", async () => {
    write("staged.ts", "staged by the person\n");
    git(repo, "add", "staged.ts");
    write("a.ts", "a\n");
    write(".git/hooks/pre-commit", "#!/bin/sh\necho 'lint: a.ts has errors' >&2\nexit 1\n");
    chmodSync(join(repo, ".git/hooks/pre-commit"), 0o755);
    const before = fingerprint();
    const outcome = expectStatus(
      await ask("commit", { message: "Add a", branch: "chat/add-a" }),
      "error",
    );
    expect(outcome.message).toContain("lint: a.ts has errors");
    expect(git(repo, "status", "--porcelain=v1")).toBe("A  staged.ts\n?? a.ts");
    // Staging wrote the file's contents as loose objects, which nothing refers to.
    const unreferenced = (text: string) => text.replace(/^(count|size): .*\n/gm, "");
    expect(unreferenced(fingerprint())).toBe(unreferenced(before));
    expect(git(repo, "symbolic-ref", "--short", "HEAD")).toBe("main");
  });

  it("lets a commit that has begun finish before the daemon closes, and starts no other", async () => {
    write("a.ts", "a\n");
    write(".git/hooks/pre-commit", "#!/bin/sh\ntouch began\nsleep 1\n");
    chmodSync(join(repo, ".git/hooks/pre-commit"), 0o755);
    const committing = ask("commit", { message: "Add a" });
    await vi.waitFor(() => expect(existsSync(join(repo, "began"))).toBe(true), 10_000);
    const queued = ask("commit", { message: "Began", paths: ["began"] });
    await service.close();
    // Nothing waited for the reply: the commit is there by the time closing is over.
    expect(git(repo, "log", "-1", "--format=%s")).toBe("Add a");
    expectStatus(await committing, "committed");
    // One that was waiting its turn does not start once the clients are gone.
    expect(expectStatus(await queued, "error").message).toMatch(/shutting down/);
    expect(expectStatus(await ask("commit", { message: "Began" }), "error").message).toMatch(
      /shutting down/,
    );
    expect(git(repo, "status", "--porcelain=v1")).toBe("?? began");
  });

  it("stops waiting for a commit after a while, which Git finishes by itself", async () => {
    write("a.ts", "a\n");
    write(".git/hooks/pre-commit", "#!/bin/sh\ntouch began\nsleep 2\n");
    chmodSync(join(repo, ".git/hooks/pre-commit"), 0o755);
    const committing = ask("commit", { message: "Add a" });
    await vi.waitFor(() => expect(existsSync(join(repo, "began"))).toBe(true), 10_000);
    const started = Date.now();
    await service.close(50);
    expect(Date.now() - started).toBeLessThan(1500);
    expect(git(repo, "log", "-1", "--format=%s")).toBe("Initial");
    expectStatus(await committing, "committed");
    expect(git(repo, "log", "-1", "--format=%s")).toBe("Add a");
  });

  it("undoes a new branch that a hook refused after Git had switched to it", async () => {
    write("a.ts", "a\n");
    write(".git/hooks/post-checkout", "#!/bin/sh\nexit 1\n");
    chmodSync(join(repo, ".git/hooks/post-checkout"), 0o755);
    expect((await ask("commit", { message: "Add a", branch: "chat/add-a" })).status).toBe("error");
    expect(git(repo, "symbolic-ref", "--short", "HEAD")).toBe("main");
    expect(git(repo, "branch", "--list", "chat/add-a")).toBe("");
  });

  it.skipIf(process.platform === "win32")(
    "commits the file that was chosen when its name has a backslash",
    async () => {
      write("a\\b.ts", "named with a backslash\n");
      write("a/b.ts", "in a folder\n");
      const done = expectStatus(
        await ask("commit", { message: "One file", paths: ["a\\b.ts"] }),
        "committed",
      );
      expect(git(repo, "show", "--name-only", "--format=", "-z", done.sha)).toBe("a\\b.ts\0");
    },
  );

  it.skipIf(process.platform === "win32")(
    "stops a hook that never ends, so later requests are not held up",
    async () => {
      const started = Date.now();
      await expect(
        runGit(repo, ["-c", "alias.hang=!sleep 30 & sleep 30", "hang"], { timeout: 300 }),
      ).rejects.toThrow("Git took too long");
      expect(Date.now() - started).toBeLessThan(5000);
    },
  );

  it("says what is missing: an identity, a branch, a finished merge", async () => {
    write("a.ts", "a\n");
    git(repo, "config", "--unset", "user.email");
    git(repo, "config", "user.useConfigOnly", "true");
    expect(expectStatus(await ask("commit", { message: "x" }), "error").message).toMatch(
      /no name and email/,
    );
    git(repo, "config", "user.email", "test@example.com");

    git(repo, "checkout", "--quiet", "--detach");
    expect(expectStatus(await ask("commit", { message: "x" }), "error").message).toMatch(
      /No branch is checked out/,
    );
    git(repo, "switch", "--quiet", "main");
    rmSync(join(repo, "a.ts"));

    git(repo, "switch", "--quiet", "--create", "other");
    write("README.md", "theirs\n");
    commitAll("Theirs");
    git(repo, "switch", "--quiet", "main");
    write("README.md", "ours\n");
    commitAll("Ours");
    expect(() => git(repo, "merge", "other")).toThrow();
    expect(expectStatus(await ask("commit", { message: "x" }), "error").message).toBe(
      "Finish the merge in a terminal before committing.",
    );
    expect(await state()).toMatchObject({ operation: "merge", conflicted: true });
  });
});

describe("push", () => {
  let remote: string;
  beforeEach(() => {
    remote = join(directory, "remote.git");
    execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", remote]);
    git(repo, "remote", "add", "origin", remote);
  });

  it("pushes the branch and remembers where it went", async () => {
    expect(await state()).toMatchObject({ remote: "origin", upstream: null });
    const first = expectStatus(await ask("push", {}), "pushed");
    expect(first.state.upstream).toEqual({ remote: "origin", branch: "main", ahead: 0, behind: 0 });
    expect(git(remote, "rev-parse", "main")).toBe(git(repo, "rev-parse", "HEAD"));

    write("a.ts", "a\n");
    expectStatus(await ask("commit", { message: "Add a", branch: "chat/add-a" }), "committed");
    expect(expectStatus(await ask("push", {}), "pushed").state.upstream).toMatchObject({
      branch: "chat/add-a",
      ahead: 0,
    });
    expect(git(remote, "rev-parse", "chat/add-a")).toBe(git(repo, "rev-parse", "HEAD"));
    expect((await state()).baseBranch).toBe("main");
  });

  it("never overwrites commits the remote has and this machine lacks", async () => {
    expectStatus(await ask("push", {}), "pushed");
    const other = join(directory, "other");
    execFileSync("git", ["clone", "--quiet", remote, other]);
    git(other, "config", "user.name", "Other");
    git(other, "config", "user.email", "other@example.com");
    write("theirs.ts", "theirs\n", other);
    commitAll("Theirs", other);
    git(other, "push", "--quiet");
    const theirs = git(remote, "rev-parse", "main");

    write("ours.ts", "ours\n");
    expectStatus(await ask("commit", { message: "Ours" }), "committed");
    expect(await ask("push", {})).toEqual({
      status: "error",
      message:
        "The remote branch has commits this machine does not. Pull them in a terminal, then push again.",
    });
    expect(git(remote, "rev-parse", "main")).toBe(theirs);
  });

  it("explains a missing or unreachable remote, and a checkout with nothing to push", async () => {
    git(repo, "remote", "set-url", "origin", join(directory, "missing.git"));
    expect(expectStatus(await ask("push", {}), "error").message).toMatch(/could not reach/);
    git(repo, "remote", "remove", "origin");
    expect(expectStatus(await ask("push", {}), "error").message).toBe(
      "This repository has no remote to push to.",
    );
    git(repo, "checkout", "--quiet", "--detach");
    expect(expectStatus(await ask("push", {}), "error").message).toMatch(/No branch/);
  });
});

describe("create pull request", () => {
  let remote: string;
  const api = () => {
    const calls: unknown[] = [];
    const stub: CreatePullRequestApi = {
      repository: vi.fn(async () => ({ id: "R_1", defaultBranch: "main" })),
      create: vi.fn(async (_token, input) => {
        calls.push(input);
        return { number: 7, url: "https://github.com/hologram/app/pull/7" };
      }),
    };
    return { stub, calls };
  };
  const signedIn = (stub: CreatePullRequestApi, created = vi.fn()) =>
    new ChatGit(store, {
      credentials: new GitHubCredentials(async () => "token"),
      api: stub,
      created,
    });
  /** A github.com address that really pushes to the local bare repository. */
  const gitHubRemote = (name: string, slug: string) => {
    git(repo, "remote", "add", name, `https://github.com/${slug}.git`);
    git(repo, "config", `url.${remote}.insteadOf`, `https://github.com/${slug}.git`);
  };
  beforeEach(async () => {
    remote = join(directory, "remote.git");
    execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", remote]);
    gitHubRemote("origin", "hologram/app");
    expectStatus(await ask("push", {}), "pushed");
  });

  it("opens one for a pushed branch and refreshes the repository's listing", async () => {
    const { stub, calls } = api();
    const created = vi.fn();
    const from = signedIn(stub, created);
    write("a.ts", "a\n");
    expectStatus(await ask("commit", { message: "Add a", branch: "chat/add-a" }), "committed");
    expect(await ask("create-pull-request", { title: "Add a" }, from)).toEqual({
      status: "error",
      message: "Push this branch before opening a pull request.",
    });
    expectStatus(await ask("push", {}), "pushed");
    write("b.ts", "b\n");
    expectStatus(await ask("commit", { message: "Add b" }), "committed");
    expect(
      expectStatus(await ask("create-pull-request", { title: "Add a" }, from), "error").message,
    ).toMatch(/Push this branch/);
    expectStatus(await ask("push", {}), "pushed");

    expect(
      await ask("create-pull-request", { title: "Add a", body: "Why", draft: true }, from),
    ).toEqual({
      status: "pull-request-created",
      repository: "hologram/app",
      number: 7,
      url: "https://github.com/hologram/app/pull/7",
    });
    expect(calls).toEqual([
      {
        repositoryId: "R_1",
        base: "main",
        head: "chat/add-a",
        title: "Add a",
        body: "Why",
        draft: true,
      },
    ]);
    expect(created).toHaveBeenCalledWith("hologram/app");
  });

  it("opens from a fork against the repository it was forked from", async () => {
    const { stub, calls } = api();
    git(repo, "remote", "rename", "origin", "upstream");
    git(repo, "config", "--unset", `url.${remote}.insteadOf`);
    const fork = join(directory, "fork.git");
    execFileSync("git", ["init", "--quiet", "--bare", fork]);
    git(repo, "remote", "add", "origin", "https://github.com/someone/app.git");
    git(repo, "config", `url.${fork}.insteadOf`, "https://github.com/someone/app.git");
    write("a.ts", "a\n");
    expectStatus(await ask("commit", { message: "Add a", branch: "fix" }), "committed");
    git(repo, "config", "branch.fix.pushRemote", "origin");
    expectStatus(await ask("push", {}), "pushed");
    expectStatus(
      await ask("create-pull-request", { title: "Fix", base: "release" }, signedIn(stub)),
      "pull-request-created",
    );
    expect(stub.repository).toHaveBeenCalledWith("token", { owner: "hologram", name: "app" });
    expect(calls).toMatchObject([{ base: "release", head: "someone:fix" }]);

    // A remote that pushes somewhere other than where it fetches from: the branch is where it went.
    git(repo, "remote", "set-url", "origin", "https://github.com/mirror/app.git");
    git(repo, "remote", "set-url", "--push", "origin", "https://github.com/someone/app.git");
    expectStatus(
      await ask("create-pull-request", { title: "Fix" }, signedIn(stub)),
      "pull-request-created",
    );
    expect(calls.at(-1)).toMatchObject({ head: "someone:fix" });
  });

  it("refuses without creating anything when it cannot work", async () => {
    const { stub } = api();
    expect(await ask("create-pull-request", { title: "x" }, signedIn(stub))).toEqual({
      status: "error",
      message:
        "This branch is main, the branch pull requests merge into. Commit to a new branch first.",
    });
    const signedOut = new ChatGit(store, {
      credentials: new GitHubCredentials(async () => null),
      api: stub,
    });
    expect((await ask("create-pull-request", { title: "x" }, signedOut)).status).toBe("signed-out");

    write("a.ts", "a\n");
    expectStatus(await ask("commit", { message: "Add a", branch: "chat/add-a" }), "committed");
    expectStatus(await ask("push", {}), "pushed");
    const exists: CreatePullRequestApi = {
      ...stub,
      create: async () => {
        throw new Error("A pull request already exists for hologram:chat/add-a.");
      },
    };
    expect(await ask("create-pull-request", { title: "x" }, signedIn(exists))).toEqual({
      status: "error",
      message: "A pull request already exists for hologram:chat/add-a.",
    });
    const rejected: CreatePullRequestApi = {
      ...stub,
      repository: async () => {
        throw new GitHubAuthError("rejected");
      },
    };
    expect((await ask("create-pull-request", { title: "x" }, signedIn(rejected))).status).toBe(
      "signed-out",
    );
    expect(stub.create).not.toHaveBeenCalled();

    git(repo, "remote", "set-url", "origin", "https://gitlab.com/hologram/app.git");
    expect(
      expectStatus(await ask("create-pull-request", { title: "x" }, signedIn(stub)), "error")
        .message,
    ).toBe("This repository has no remote on github.com.");
  });
});

describe("which repository", () => {
  it("answers for a child repository of a folder, and only for the project's folders", async () => {
    const folder = join(directory, "workspace");
    init(join(folder, "app"));
    write("a.ts", "a\n", join(folder, "app"));
    projectId = addProject(folder);
    expect(await ask("status", {})).toEqual({ status: "no-repository" });
    expect(
      expectStatus(await ask("changes", { scope: "uncommitted", folder: "app" }), "changes").files,
    ).toHaveLength(1);
    expect(await ask("status", { folder: "elsewhere" })).toMatchObject({ status: "error" });
    expect(await ask("status", { directory: directory })).toEqual({
      status: "error",
      message: "This folder does not belong to the workspace.",
    });
    const stale = await service.request({
      type: "git.request",
      requestId: randomUUID(),
      operation: { kind: "status", epoch: randomUUID(), projectId },
    });
    expect(stale.outcome.status).toBe("error");
  });
});

it("reads Git's tree comparison, renames and binaries included", () => {
  expect(
    parseTreeDiff(
      "M\0a b.ts\0R090\0old.ts\0new.ts\0A\0bin\0D\0gone\0",
      "3\t1\ta b.ts\x002\t0\t\0old.ts\0new.ts\0-\t-\tbin\x000\t4\tgone\0",
    ),
  ).toEqual([
    { path: "a b.ts", change: "modified", additions: 3, deletions: 1, binary: false },
    {
      path: "new.ts",
      change: "renamed",
      from: "old.ts",
      additions: 2,
      deletions: 0,
      binary: false,
    },
    { path: "bin", change: "added", additions: 0, deletions: 0, binary: true },
    { path: "gone", change: "deleted", additions: 0, deletions: 4, binary: false },
  ]);
});
