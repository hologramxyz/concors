import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionChangesOperation, SessionChangesResult } from "@concors/protocol";
import { GitHubCredentials } from "../github/credentials.ts";
import type { PullRequestCreator } from "../github/pull-request-create.ts";
import type { WorkspaceStore } from "../workspace/store.ts";
import { SessionChangesService } from "./service.ts";
import { SessionChangeTracker } from "./tracker.ts";
import { agent, gitRepo, host } from "./testing.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const step of cleanup.splice(0)) step();
});

function setup(options: { remote?: boolean } = {}) {
  const root = gitRepo();
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim();
  let bare: string | null = null;
  if (options.remote) {
    bare = mkdtempSync(join(tmpdir(), "concors-remote-"));
    execFileSync("git", ["init", "-q", "--bare", bare]);
    // The remote reads as GitHub, as a real checkout's does, but pushes land in the local copy.
    git("remote", "add", "origin", "https://github.com/acme/site.git");
    git("config", `url.${bare}.insteadOf`, "https://github.com/acme/site.git");
    git("push", "-q", "origin", "main");
    git("remote", "set-head", "origin", "main");
  }
  const first = agent(root, { name: "Fix the header" });
  const second = agent(root, { name: "Write the docs" });
  const fake = host([first, second]);
  const tracker = new SessionChangeTracker(fake);
  const creator: PullRequestCreator = {
    defaultBranch: vi.fn(async () => "main"),
    create: vi.fn(async () => ({
      number: 7,
      url: "https://github.com/acme/site/pull/7",
      created: true,
    })),
  };
  const store = { agent: (id: string) => fake.byId.get(id) } as unknown as WorkspaceStore;
  const service = new SessionChangesService(
    store,
    tracker,
    new GitHubCredentials(async () => "token"),
    creator,
  );
  cleanup.push(() => {
    tracker.close();
    rmSync(root, { recursive: true, force: true });
    if (bare) rmSync(bare, { recursive: true, force: true });
  });
  const request = async (operation: SessionChangesOperation) =>
    (await service.request({ type: "changes.request", requestId: randomUUID(), operation }))
      .outcome as SessionChangesResult["outcome"];
  return { root, git, first, second, fake, tracker, request, creator, bare };
}

describe("SessionChangesService", () => {
  it("lists only the session's files, with diffs and a commit message from its title", async () => {
    const { root, first, second, tracker, request } = setup();
    writeFileSync(join(root, "app.ts"), "one\n2\nthree\n");
    writeFileSync(join(root, "new.ts"), "hello\n");
    writeFileSync(join(root, "style.css"), "p {}\n");
    await tracker.edited(first.id, root, ["app.ts", "new.ts"]);
    await tracker.edited(second.id, root, ["style.css"]);
    const outcome = await request({ kind: "list", sessionId: first.id });
    expect(outcome.status).toBe("listed");
    if (outcome.status !== "listed") return;
    expect(outcome.changes).toMatchObject({
      branch: "main",
      gitHub: false,
      message: "Fix the header",
      more: 0,
    });
    const files = Object.fromEntries(outcome.changes.files.map((file) => [file.path, file]));
    expect(Object.keys(files).sort()).toEqual(["app.ts", "new.ts"]);
    expect(files["app.ts"]).toMatchObject({ status: "modified", added: 1, removed: 1 });
    expect(files["app.ts"]?.diff).toBe("@@ -1,3 +1,3 @@\n one\n-two\n+2\n three");
    expect(files["new.ts"]).toMatchObject({
      status: "added",
      added: 1,
      diff: "@@ -0,0 +1,1 @@\n+hello",
    });
  });

  it("commits exactly the session's files and leaves everything else as it was", async () => {
    const { root, git, first, second, fake, tracker, request } = setup();
    writeFileSync(join(root, "app.ts"), "changed\n");
    writeFileSync(join(root, "new.ts"), "hello\n");
    writeFileSync(join(root, "style.css"), "p {}\n");
    git("add", "style.css");
    await tracker.edited(first.id, root, ["app.ts", "new.ts"]);
    await tracker.edited(second.id, root, ["style.css"]);
    await tracker.reconcile(root);

    const outcome = await request({
      kind: "commit",
      sessionId: first.id,
      paths: ["app.ts", "new.ts"],
      message: "Fix the header",
    });
    expect(outcome).toMatchObject({ status: "committed", branch: "main", files: 2 });
    expect(git("show", "--name-only", "--format=%s", "HEAD").split("\n").filter(Boolean)).toEqual([
      "Fix the header",
      "app.ts",
      "new.ts",
    ]);
    // The other session's staged file is still staged and still its own.
    expect(git("status", "--porcelain")).toBe("M  style.css");
    expect(fake.byId.get(first.id)?.changes).toBeUndefined();
    expect(fake.byId.get(second.id)?.changes?.files).toBe(1);
  });

  it("refuses files the session did not change", async () => {
    const { root, first, second, tracker, request } = setup();
    writeFileSync(join(root, "style.css"), "p {}\n");
    await tracker.edited(second.id, root, ["style.css"]);
    const outcome = await request({
      kind: "commit",
      sessionId: first.id,
      paths: ["style.css"],
      message: "Sneaky",
    });
    expect(outcome).toMatchObject({ status: "error" });
  });

  it("commits on a new branch, keeping other sessions' edits in the folder", async () => {
    const { root, git, first, second, tracker, request } = setup();
    writeFileSync(join(root, "app.ts"), "changed\n");
    writeFileSync(join(root, "style.css"), "p {}\n");
    await tracker.edited(first.id, root, ["app.ts"]);
    await tracker.edited(second.id, root, ["style.css"]);
    const outcome = await request({
      kind: "commit",
      sessionId: first.id,
      paths: ["app.ts"],
      message: "Fix the header",
      branch: "fix-header",
    });
    expect(outcome).toMatchObject({ status: "committed", branch: "fix-header" });
    expect(git("rev-parse", "--abbrev-ref", "HEAD")).toBe("fix-header");
    expect(git("status", "--porcelain")).toBe("M style.css");
  });

  it("opens a pull request from a new branch made from the current one", async () => {
    const { root, git, first, tracker, request, creator, bare } = setup({ remote: true });
    writeFileSync(join(root, "app.ts"), "changed\n");
    await tracker.edited(first.id, root, ["app.ts"]);
    const listed = await request({ kind: "list", sessionId: first.id });
    expect(listed).toMatchObject({
      changes: { gitHub: true, branch: "main", defaultBranch: "main" },
    });
    // Not from main itself.
    expect(
      await request({
        kind: "open-pr",
        sessionId: first.id,
        paths: ["app.ts"],
        message: "Fix the header",
        title: "Fix the header",
        body: "",
        branch: "main",
      }),
    ).toMatchObject({ status: "error" });

    const outcome = await request({
      kind: "open-pr",
      sessionId: first.id,
      paths: ["app.ts"],
      message: "Fix the header",
      title: "Fix the header",
      body: "From Concors",
      branch: "fix-header",
    });
    expect(outcome).toMatchObject({
      status: "pull-request",
      number: 7,
      branch: "fix-header",
      created: true,
      repository: { owner: "acme", name: "site" },
    });
    expect(creator.create).toHaveBeenCalledWith(
      "token",
      { owner: "acme", name: "site" },
      { title: "Fix the header", body: "From Concors", head: "fix-header", base: "main" },
    );
    const pushed = execFileSync("git", ["-C", bare!, "rev-parse", "fix-header"], {
      encoding: "utf8",
    }).trim();
    expect(pushed).toBe(git("rev-parse", "HEAD"));
  });

  it("answers same-file warnings and clears a session's list", async () => {
    const { root, first, second, fake, tracker, request } = setup();
    writeFileSync(join(root, "app.ts"), "x\n");
    await tracker.edited(second.id, root, ["app.ts"]);
    await tracker.edited(first.id, root, ["app.ts"]);
    const warning = fake.byId.get(first.id)?.fileOverlaps?.[0];
    expect(
      await request({
        kind: "overlap",
        sessionId: first.id,
        overlapId: warning!.id,
        action: "dismiss",
      }),
    ).toEqual({ status: "updated" });
    expect(fake.byId.get(first.id)?.fileOverlaps).toBeUndefined();
    expect(await request({ kind: "clear", sessionId: first.id })).toEqual({ status: "updated" });
    expect(fake.byId.get(first.id)?.changes).toBeUndefined();
    // The file itself is untouched, and still the other session's.
    expect(fake.byId.get(second.id)?.changes?.files).toBe(1);
  });
});
