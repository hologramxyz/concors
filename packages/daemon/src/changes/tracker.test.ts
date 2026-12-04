import { execFileSync } from "node:child_process";
import {
  closeSync,
  constants,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import * as repositories from "../projects/repositories.ts";
import { SessionChangeTracker } from "./tracker.ts";
import * as git from "./git.ts";
import { agent, gitRepo, host } from "./testing.ts";
import { checkoutStatus, diffBody, lineCounts, parseNumstat, parseStatus, runGit } from "./git.ts";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const roots: string[] = [];
const trackers: SessionChangeTracker[] = [];
afterEach(async () => {
  for (const tracker of trackers.splice(0)) await tracker.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function setup(count = 1) {
  const root = gitRepo();
  roots.push(root);
  const sessions = Array.from({ length: count }, () => agent(root));
  const fake = host(sessions);
  const tracker = new SessionChangeTracker(fake);
  trackers.push(tracker);
  return { root, sessions, fake, tracker };
}
const turn = async (
  tracker: SessionChangeTracker,
  fake: ReturnType<typeof host>,
  id: string,
  work: () => void | Promise<void>,
) => {
  const idle = fake.byId.get(id) as AgentInfo;
  const working = { ...idle, status: "working" as const, turnId: randomUUID() };
  fake.byId.set(id, working);
  await tracker.observe(idle, working);
  await work();
  const done = { ...working, status: "done" as const };
  fake.byId.set(id, done);
  await tracker.observe(working, done);
};

async function publish(
  tracker: SessionChangeTracker,
  sessionId: string,
  root: string,
  path: string,
) {
  const head = (await runGit(root, ["rev-parse", "HEAD"])).trim();
  const revision = await git.commitBehind(root, [path], "Published", head);
  const pull = { number: 1, url: "https://github.com/example/repo/pull/1", branch: "feature" };
  tracker.sentInPullRequest(sessionId, [path], pull, revision);
  return pull;
}

describe("Git output", () => {
  it("reads status with untracked, deleted and staged files", () => {
    const status = parseStatus(" M app.ts\0?? new file.ts\0 D gone.ts\0A  staged.ts\0");
    expect([...status]).toEqual([
      ["app.ts", "modified"],
      ["new file.ts", "added"],
      ["gone.ts", "deleted"],
      ["staged.ts", "added"],
    ]);
  });
  it("reads line counts and marks binary files", () => {
    const counts = parseNumstat("3\t1\tapp.ts\0-\t-\tlogo.png\0");
    expect(counts.get("app.ts")).toEqual({ added: 3, removed: 1, binary: false });
    expect(counts.get("logo.png")).toEqual({ added: 0, removed: 0, binary: true });
  });
  it("keeps a diff from its first hunk", () => {
    expect(
      diffBody("diff --git a/x b/x\nindex 1..2\n--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n"),
    ).toBe("@@ -1 +1 @@\n-a\n+b");
  });
});

describe("working-tree line counts", () => {
  it("matches numstat without asking Git to map the worktree files", async () => {
    const root = gitRepo();
    roots.push(root);
    await runGit(root, ["config", "core.autocrlf", "false"]);
    const initial = {
      "added-lines": "first\nlast\n",
      "removed-lines": "first\nkeep\nlast\n",
      modified: "first\nbefore\nlast\n",
      deleted: "one\ntwo",
      renamed: "same\n",
      binary: "abc\0def\n",
      text: `${"x".repeat(8_000)}\0\nold\n`,
      crlf: "first\r\nold\r\nlast\r\n",
      lf: "first\nold\nlast\n",
      "no-newline": "first\nlast\n",
    };
    for (const [path, content] of Object.entries(initial)) writeFileSync(join(root, path), content);
    await runGit(root, ["add", "."]);
    await runGit(root, ["commit", "-m", "Line-count cases"]);
    await runGit(root, ["config", "core.autocrlf", "true"]);
    const changed = {
      "added-lines": "first\nnew\nlast\n",
      "removed-lines": "first\nlast\n",
      modified: "first\nafter\nlast\n",
      binary: "abc\0xyz\n",
      text: `${"x".repeat(8_000)}\0\nnew\n`,
      crlf: "first\r\nnew\r\nlast\r\n",
      lf: "first\r\nnew\r\nlast\r\n",
      "no-newline": "first\nlast",
      "staged-new": "one\ntwo",
      "untracked-é": "one\ntwo\n",
    };
    for (const [path, content] of Object.entries(changed)) writeFileSync(join(root, path), content);
    unlinkSync(join(root, "deleted"));
    renameSync(join(root, "renamed"), join(root, "new-name"));
    await runGit(root, ["add", "--", "staged-new", "new-name"]);

    const expected = parseNumstat(
      await runGit(root, ["diff", "HEAD", "--numstat", "-z", "--no-renames", "--no-ext-diff"]),
    );
    expected.set("untracked-é", { added: 2, removed: 0, binary: false });
    const safeGit: git.GitRun = (cwd, args, options) => {
      expect(["rev-parse", "cat-file", "config", "check-attr", "ls-tree"]).toContain(args[0]);
      return runGit(cwd, args, options);
    };
    expect(await lineCounts(root, await checkoutStatus(root), safeGit)).toEqual(expected);
    expect(expected.size).toBe(Object.keys(changed).length + 3);
  });

  it("counts a worktree file too large for Git to mmap", async () => {
    const root = gitRepo();
    roots.push(root);
    const path = "app.ts";
    writeFileSync(join(root, path), `${"x".repeat(128 * 1024)}\n`);
    const limited: git.GitRun = (cwd, args, options) =>
      runGit(cwd, args, { ...options, env: { ...options?.env, GIT_MMAP_LIMIT: "65536" } });
    await expect(limited(root, ["diff", "HEAD", "--numstat", "--", path])).rejects.toThrow(
      /attempting to mmap .* over limit/,
    );
    expect(await lineCounts(root, new Map([[path, "modified"]]), limited)).toEqual(
      new Map([[path, { added: 1, removed: 3, binary: false }]]),
    );
  });

  it("matches numstat after converting working-tree encodings and line endings", async () => {
    const root = gitRepo();
    roots.push(root);
    const le = "encoded-le";
    const be = "encoded-be";
    writeFileSync(
      join(root, ".gitattributes"),
      `${le} working-tree-encoding=UTF-16LE text eol=crlf\n${be} working-tree-encoding=UTF-16\n`,
    );
    writeFileSync(join(root, le), Buffer.from("été\r\nold\r\n", "utf16le"));
    writeFileSync(join(root, be), Buffer.from("\uFEFFété\nold\n", "utf16le").swap16());
    await runGit(root, ["add", "--", ".gitattributes", le, be]);
    await runGit(root, ["commit", "-m", "Add encoded files"]);
    writeFileSync(join(root, le), Buffer.from("été\r\nnew\r\nextra\r\n", "utf16le"));
    writeFileSync(join(root, be), Buffer.from("\uFEFFété\nnew\nextra\n", "utf16le").swap16());

    const expected = parseNumstat(await runGit(root, ["diff", "HEAD", "--numstat", "-z"]));
    expect(expected).toEqual(
      new Map([le, be].map((path) => [path, { added: 2, removed: 1, binary: false }])),
    );
    expect(await lineCounts(root, await checkoutStatus(root))).toEqual(expected);
  });

  it("matches numstat when diff attributes override NUL detection", async () => {
    const root = gitRepo();
    roots.push(root);
    writeFileSync(join(root, ".gitattributes"), "opaque -diff\nmacro binary\nforced diff\n");
    writeFileSync(join(root, "opaque"), "first\n");
    writeFileSync(join(root, "macro"), "first\n");
    writeFileSync(join(root, "forced"), "first\0\n");
    await runGit(root, ["add", "."]);
    await runGit(root, ["commit", "-m", "Set diff attributes"]);
    writeFileSync(join(root, "opaque"), "changed\n");
    unlinkSync(join(root, "macro"));
    writeFileSync(join(root, "forced"), "changed\0\n");

    const expected = parseNumstat(await runGit(root, ["diff", "HEAD", "--numstat", "-z"]));
    expect(expected).toEqual(
      new Map([
        ["forced", { added: 1, removed: 1, binary: false }],
        ["macro", { added: 0, removed: 0, binary: true }],
        ["opaque", { added: 0, removed: 0, binary: true }],
      ]),
    );
    expect(await lineCounts(root, await checkoutStatus(root))).toEqual(expected);
  });

  it.each(["added", "modified", "dirty", "deleted", "cached removal"])(
    "matches numstat for a %s submodule",
    async (change) => {
      const root = gitRepo();
      const origin = gitRepo();
      roots.push(root, origin);
      const path = "sub module";
      const directory = join(root, path);
      await runGit(origin, ["commit", "--allow-empty", "-m", "Submodule-only commit"]);
      await runGit(root, ["-c", "protocol.file.allow=always", "submodule", "add", origin, path]);
      if (change !== "added") await runGit(root, ["commit", "-m", "Add submodule"]);
      if (change === "modified" || change === "dirty") {
        writeFileSync(join(directory, "app.ts"), "submodule change\n");
        if (change === "modified")
          await runGit(directory, [
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "-am",
            "Change submodule",
          ]);
      } else if (change === "deleted") {
        rmSync(directory, { recursive: true, force: true });
      } else if (change === "cached removal") {
        await runGit(root, ["rm", "--cached", "--", path]);
      }

      const expected = parseNumstat(
        await runGit(root, ["diff", "HEAD", "--numstat", "-z", "--", path]),
      );
      expect(expected.get(path)).toEqual({
        added: ["deleted", "cached removal", "dirty"].includes(change) ? 0 : 1,
        removed: ["added", "dirty"].includes(change) ? 0 : 1,
        binary: false,
      });
      const status = await checkoutStatus(root);
      expect(status.has(path)).toBe(true);
      status.delete(".gitmodules");
      expect(await lineCounts(root, status)).toEqual(expected);
    },
  );

  it("returns no counts for an empty set of paths", async () => {
    const run = vi.fn<git.GitRun>();
    expect(await lineCounts("", new Map(), run)).toEqual(new Map());
    expect(run).not.toHaveBeenCalled();
  });

  it("counts new files before the first commit", async () => {
    const root = mkdtempSync(join(tmpdir(), "concors-counts-"));
    roots.push(root);
    await runGit(root, ["init", "-q"]);
    writeFileSync(join(root, "app.ts"), "one\ntwo");
    expect(await lineCounts(root, await checkoutStatus(root))).toEqual(
      new Map([["app.ts", { added: 2, removed: 0, binary: false }]]),
    );
  });

  it("rejects a truncated Git blob instead of reporting it as a deletion", async () => {
    const run: git.GitRun = async (_cwd, args) => {
      if (args[0] === "rev-parse") return "HEAD\n";
      return args[1]?.startsWith("--batch-check=") ? "blob 10\n" : "blob 10\nabc\n";
    };
    await expect(lineCounts("", new Map([["app.ts", "modified"]]), run)).rejects.toThrow(
      "Incomplete Git object",
    );
  });

  it("does not fetch oversized committed blobs and splits batches without losing other counts", async () => {
    const root = gitRepo();
    roots.push(root);
    const large = "large";
    const names = Array.from({ length: 9 }, (_, index) => `blob-${index}`);
    const mib = 1024 * 1024;
    const bytes = Buffer.alloc(mib, "x");
    writeFileSync(join(root, large), Buffer.alloc(mib + 1, "x"));
    for (const path of names) writeFileSync(join(root, path), bytes);
    await runGit(root, ["add", "--", large, ...names]);
    await runGit(root, ["commit", "-qm", "Add large blobs"]);
    for (const path of [large, ...names]) unlinkSync(join(root, path));
    const run = vi.fn(runGit);

    const counts = await lineCounts(root, await checkoutStatus(root), run);
    expect(counts).toEqual(
      new Map<string, git.LineCounts>([
        [large, { added: 0, removed: 0, binary: false, unavailable: true }],
        ...names.map((path) => [path, { added: 0, removed: 1, binary: false }] as const),
      ]),
    );
    const batches = run.mock.calls.filter(([, args]) => args[1]?.startsWith("--batch="));
    expect(batches.length).toBeGreaterThan(1);
    expect(batches.every(([, , options]) => !options?.input?.includes(`:${large}\0`))).toBe(true);
  });

  it("bounds the worktree read of oversized binary and text files", async () => {
    const root = gitRepo();
    roots.push(root);
    const mib = 1024 * 1024;
    const binary = join(root, "large.bin");
    writeFileSync(binary, "");
    truncateSync(binary, 512 * mib);
    const text = `first\n${"x".repeat(mib)}\nnot counted\n`;
    writeFileSync(join(root, "new.txt"), text);
    writeFileSync(join(root, "app.ts"), text);
    writeFileSync(join(root, "style.css"), "changed\n");

    expect(await lineCounts(root, await checkoutStatus(root))).toEqual(
      new Map([
        ["app.ts", { added: 0, removed: 0, binary: false, unavailable: true }],
        ["large.bin", { added: 0, removed: 0, binary: false, unavailable: true }],
        ["new.txt", { added: 0, removed: 0, binary: false, unavailable: true }],
        ["style.css", { added: 1, removed: 1, binary: false }],
      ]),
    );
  });

  it("replaces stale line counts when tracked text exceeds the read cap", async () => {
    const { root, sessions, tracker } = setup();
    const [session] = sessions as [AgentInfo];
    const path = "app.ts";
    const file = join(root, path);
    writeFileSync(file, "one\nedited\nthree\n");
    await tracker.edited(session.id, root, [path]);
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files).toMatchObject([{ path, added: 1, removed: 1 }]);

    writeFileSync(file, "x".repeat(1024 * 1024 + 1));
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files).toMatchObject([
      { path, added: 0, removed: 0, lineCountsUnavailable: true },
    ]);
    writeFileSync(file, "one\nchanged again\nthree\n");
    await tracker.reconcile(root);
    const updated = tracker.files(session.id)?.files[0];
    expect(updated).toMatchObject({ added: 1, removed: 1 });
    expect(updated?.lineCountsUnavailable).toBeUndefined();
  });

  it("replaces stale line counts when diffing a rewrite exceeds the deadline", async () => {
    const { root, sessions, tracker } = setup();
    const [session] = sessions as [AgentInfo];
    const path = "app.ts";
    const file = join(root, path);
    const before = "original\n".repeat(30_000);
    writeFileSync(file, before);
    await runGit(root, ["add", "--", path]);
    await runGit(root, ["commit", "-m", "Add the original text"]);
    writeFileSync(file, before + "one added line\n");
    await tracker.edited(session.id, root, [path]);
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files).toMatchObject([{ path, added: 1, removed: 0 }]);

    writeFileSync(file, "replacement\n".repeat(30_000));
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files).toMatchObject([
      { path, added: 0, removed: 0, lineCountsUnavailable: true },
    ]);
  });

  it("replaces stale line counts when the committed blob exceeds the read cap", async () => {
    const { root, sessions, tracker } = setup();
    const [session] = sessions as [AgentInfo];
    const path = "app.ts";
    const file = join(root, path);
    const head = (await runGit(root, ["rev-parse", "HEAD"])).trim();
    const largeText = "unchanged line\n".repeat(80_000);
    writeFileSync(file, largeText);
    const large = await git.commitBehind(root, [path], "Commit oversized text", head);
    writeFileSync(file, "one\nedited\nthree\n");
    await tracker.edited(session.id, root, [path]);
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files).toMatchObject([{ path, added: 1, removed: 1 }]);

    await runGit(root, ["update-ref", "HEAD", large, head]);
    writeFileSync(file, largeText + "one added line\n");
    const status = new Map([[path, "modified" as const]]);
    const count = await lineCounts(root, status);
    expect(count.get(path)).toEqual({ added: 0, removed: 0, binary: false, unavailable: true });
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files).toMatchObject([
      { path, added: 0, removed: 0, lineCountsUnavailable: true },
    ]);
  });

  it("counts a staged removal even when the untracked worktree copy still exists", async () => {
    const root = gitRepo();
    roots.push(root);
    const path = "app.ts";
    await runGit(root, ["rm", "--cached", "--", path]);
    expect(readFileSync(join(root, path), "utf8")).toContain("three");
    const status = await checkoutStatus(root);
    expect(status.get(path)).toBe("deleted");
    const expected = parseNumstat(
      await runGit(root, ["diff", "HEAD", "--numstat", "-z", "--no-renames", "--no-ext-diff"]),
    );
    expect(expected.get(path)).toEqual({ added: 0, removed: 3, binary: false });
    expect(await lineCounts(root, status)).toEqual(expected);
  });

  it.each(["UD", "DU"] as const)("counts the working copy in a %s conflict", async (code) => {
    const root = gitRepo();
    roots.push(root);
    const path = "app.ts";
    const file = join(root, path);
    const commitSide = async (deletes: boolean) => {
      if (deletes) await runGit(root, ["rm", "--", path]);
      else {
        writeFileSync(file, "one\ntheirs or ours\nthree\n");
        await runGit(root, ["add", "--", path]);
      }
      await runGit(root, ["commit", "-qm", deletes ? "Delete file" : "Modify file"]);
    };
    await runGit(root, ["switch", "-c", "other"]);
    await commitSide(code === "UD");
    await runGit(root, ["switch", "main"]);
    await commitSide(code === "DU");
    const base = (await runGit(root, ["rev-parse", "HEAD"])).trim();
    await expect(runGit(root, ["merge", "--no-edit", "other"])).rejects.toThrow();
    expect(await runGit(root, ["status", "--porcelain=v1", "-z"])).toContain(`${code} ${path}\0`);

    writeFileSync(file, "one\nresolution\nthree\n");
    const status = await checkoutStatus(root);
    expect(status.get(path)).toBe("modified");
    const expected = parseNumstat(
      await runGit(root, ["diff", base, "--numstat", "-z", "--no-renames", "--no-ext-diff"]),
    );
    expect(expected.get(path)).toEqual(
      code === "UD"
        ? { added: 1, removed: 1, binary: false }
        : { added: 3, removed: 0, binary: false },
    );
    expect(await lineCounts(root, status)).toEqual(expected);
  });

  it.skipIf(process.platform === "win32")(
    "counts new and retargeted symlinks without reading their targets",
    async () => {
      const root = gitRepo();
      roots.push(root);
      const path = "retargeted";
      const added = "new-link";
      symlinkSync("style.css", join(root, path));
      await runGit(root, ["add", "--", path]);
      await runGit(root, ["commit", "-qm", "Add link"]);
      unlinkSync(join(root, path));
      symlinkSync("app.ts", join(root, path));
      symlinkSync("app.ts", join(root, added));

      const counts = await lineCounts(root, await checkoutStatus(root));
      await runGit(root, ["add", "--", added]);
      const expected = parseNumstat(
        await runGit(root, ["diff", "HEAD", "--numstat", "-z", "--no-renames", "--no-ext-diff"]),
      );
      expect(expected.get(added)).toEqual({ added: 1, removed: 0, binary: false });
      expect(expected.get(path)).toEqual({ added: 1, removed: 1, binary: false });
      expect(counts).toEqual(expected);
      expect(await lineCounts(root, await checkoutStatus(root))).toEqual(expected);
    },
  );

  it.skipIf(process.platform === "win32")(
    "counts the retained symlink in a delete/modify conflict",
    async () => {
      const root = gitRepo();
      roots.push(root);
      const path = "link";
      const file = join(root, path);
      symlinkSync("style.css", file);
      await runGit(root, ["add", "--", path]);
      await runGit(root, ["commit", "-qm", "Add link"]);
      await runGit(root, ["switch", "-c", "other"]);
      unlinkSync(file);
      symlinkSync("app.ts", file);
      await runGit(root, ["add", "--", path]);
      await runGit(root, ["commit", "-qm", "Retarget link"]);
      await runGit(root, ["switch", "main"]);
      await runGit(root, ["rm", "--", path]);
      await runGit(root, ["commit", "-qm", "Delete link"]);
      await expect(runGit(root, ["merge", "--no-edit", "other"])).rejects.toThrow();
      expect(await runGit(root, ["status", "--porcelain=v1", "-z"])).toContain(`DU ${path}\0`);

      const expected = parseNumstat(
        await runGit(root, ["diff", "HEAD", "--numstat", "-z", "--no-renames", "--no-ext-diff"]),
      );
      expect(expected.get(path)).toEqual({ added: 1, removed: 0, binary: false });
      expect(await lineCounts(root, await checkoutStatus(root))).toEqual(expected);
    },
  );
});

describe("SessionChangeTracker", () => {
  it.skipIf(process.platform === "win32")(
    "closes while reconciling a symlink to a FIFO",
    async () => {
      const root = gitRepo();
      roots.push(root);
      const pipe = join(root, "pipe");
      execFileSync("mkfifo", [pipe]);
      symlinkSync("pipe", join(root, "link"));
      const session = agent(root);
      let didReadBase: () => void = () => undefined;
      const readBase = new Promise<void>((resolve) => (didReadBase = resolve));
      const tracker = new SessionChangeTracker(host([session]), async (cwd, args, options) => {
        const output = await runGit(cwd, args, options);
        if (args[0] === "cat-file") didReadBase();
        return output;
      });
      trackers.push(tracker);
      await tracker.edited(session.id, root, ["link"]);
      const reconciling = tracker.reconcile(root);
      await readBase;
      const close = tracker.close();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise((resolve) => (timer = setTimeout(resolve, 2_000, "blocked")));
      const result = await Promise.race([close, timeout]).finally(() => clearTimeout(timer));
      if (result === "blocked") {
        // Unblock a regressed reader so the failed test can still tear down.
        try {
          closeSync(openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENXIO") throw error;
        }
      }
      expect(result).toBeUndefined();
      await reconciling;
      expect(tracker.files(session.id)?.files).toMatchObject([
        { path: "link", added: 1, removed: 0 },
      ]);
    },
  );

  it("drains a running reconciliation and does not start a queued one after close", async () => {
    const root = gitRepo();
    roots.push(root);
    const session = agent(root);
    const fake = host([session]);
    let didStart: () => void = () => undefined;
    const started = new Promise<void>((resolve) => (didStart = resolve));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let scans = 0;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status") {
        scans++;
        didStart();
        await gate;
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    try {
      writeFileSync(join(root, "app.ts"), "changed\n");
      await tracker.edited(session.id, root, ["app.ts"]);
      const running = tracker.reconcile(root);
      await started;
      const queued = tracker.reconcile(root);
      const close = tracker.close();
      const pending = Symbol();
      const nextTick = new Promise((resolve) => setImmediate(resolve, pending));
      expect(await Promise.race([close, nextTick])).toBe(pending);
      release();
      await close;
      await Promise.all([running, queued]);
      await tracker.reconcile(root);
      expect(scans).toBe(1);
    } finally {
      release();
    }
  });

  it("records files the agent's tools edited, with Git's line counts", async () => {
    const { root, sessions, fake, tracker } = setup();
    const id = sessions[0]!.id;
    writeFileSync(join(root, "app.ts"), "one\n2\nthree\nfour\n");
    writeFileSync(join(root, "new.ts"), "a\nb\n");
    await tracker.edited(id, root, [join(root, "app.ts"), "new.ts", "/elsewhere/outside.ts"]);
    await tracker.reconcile(root);
    expect(fake.byId.get(id)?.changes).toMatchObject({ files: 2, added: 4, removed: 1 });
    expect(tracker.files(id)?.files.map((file) => [file.path, file.status])).toEqual(
      expect.arrayContaining([
        ["app.ts", "modified"],
        ["new.ts", "added"],
      ]),
    );
  });

  it("records an edit on the next scan after a worktree probe times out", async () => {
    const { root, sessions, tracker } = setup();
    const id = sessions[0]!.id;
    writeFileSync(join(root, "app.ts"), "changed\n");
    const probe = vi
      .spyOn(repositories, "workTreeRoot")
      .mockRejectedValueOnce(Object.assign(new Error("Git timed out"), { killed: true }));
    try {
      await tracker.edited(id, root, ["app.ts"]);
      expect(tracker.files(id)).toBeNull();
      await tracker.refreshAll();
      expect(tracker.files(id)?.files.map(({ path }) => path)).toEqual(["app.ts"]);
      expect(probe).toHaveBeenCalledTimes(2);
    } finally {
      probe.mockRestore();
    }
  });

  it("finishes a turn and recovers its edit when the pending worktree probe rejects", async () => {
    const { root, sessions, fake, tracker } = setup();
    const working = { ...sessions[0]!, status: "working" as const };
    const done = { ...working, status: "done" as const };
    let rejectProbe: (error: Error) => void = () => undefined;
    const pending = new Promise<string | null>((_resolve, reject) => (rejectProbe = reject));
    const probe = vi.spyOn(repositories, "workTreeRoot").mockReturnValueOnce(pending);
    try {
      writeFileSync(join(root, "app.ts"), "agent edit\n");
      fake.byId.set(working.id, working);
      const edited = tracker.edited(working.id, root, ["app.ts"]);
      fake.byId.set(done.id, done);
      const ended = tracker.observe(working, done);
      rejectProbe(new Error("Git timed out"));
      await Promise.all([edited, ended]);
      await tracker.refreshAll();
      expect(tracker.files(done.id)?.files.map(({ path }) => path)).toEqual(["app.ts"]);
    } finally {
      probe.mockRestore();
    }
  });

  it("does not credit a pending edit that was committed before the retry", async () => {
    const { root, sessions, tracker } = setup();
    const id = sessions[0]!.id;
    writeFileSync(join(root, "app.ts"), "agent edit\n");
    const probe = vi
      .spyOn(repositories, "workTreeRoot")
      .mockRejectedValueOnce(new Error("timeout"));
    try {
      await tracker.edited(id, root, ["app.ts"]);
      execFileSync("git", ["-C", root, "commit", "-qm", "Commit agent edit", "--", "app.ts"]);
      await tracker.edited(id, root, ["style.css"]);
      writeFileSync(join(root, "app.ts"), "later terminal edit\n");
      await tracker.reconcile(root);
      expect(tracker.files(id)?.files.map(({ path }) => path) ?? []).not.toContain("app.ts");
    } finally {
      probe.mockRestore();
    }
  });

  it("does not credit a later edit to the same path after the reported edit was committed", async () => {
    const { root, sessions, tracker } = setup();
    const id = sessions[0]!.id;
    writeFileSync(join(root, "app.ts"), "agent edit\n");
    const probe = vi
      .spyOn(repositories, "workTreeRoot")
      .mockRejectedValueOnce(new Error("timeout"));
    try {
      await tracker.edited(id, root, ["app.ts"]);
      execFileSync("git", ["-C", root, "commit", "-qm", "Commit agent edit", "--", "app.ts"]);
      writeFileSync(join(root, "app.ts"), "later terminal edit\n");
      await tracker.refreshAll();
      expect(tracker.files(id)).toBeNull();
    } finally {
      probe.mockRestore();
    }
  });

  it("keeps refreshing other edits when a recovered edit fails to save", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    writeFileSync(join(root, "app.ts"), "agent edit\n");
    writeFileSync(join(root, "style.css"), "body { color: red }\n");
    const probe = vi
      .spyOn(repositories, "workTreeRoot")
      .mockRejectedValueOnce(new Error("timeout"));
    try {
      await Promise.all([
        tracker.edited(first.id, root, ["app.ts"]),
        tracker.edited(second.id, root, ["style.css"]),
      ]);
      const save = fake.save;
      fake.save = (id, record) => {
        if (id === first.id) throw new Error("SQLite save failed");
        save(id, record);
      };
      await expect(tracker.refreshAll()).resolves.toBeUndefined();
      expect(fake.byId.get(second.id)?.changes?.files).toBe(1);
    } finally {
      probe.mockRestore();
    }
  });

  it("does not keep edits pending when Git is not installed", async () => {
    const { root, sessions, tracker } = setup();
    const id = sessions[0]!.id;
    writeFileSync(join(root, "app.ts"), "agent edit\n");
    const emptyPath = mkdtempSync(join(tmpdir(), "concors-empty-path-"));
    roots.push(emptyPath);
    const probe = vi.spyOn(repositories, "workTreeRoot");
    try {
      vi.stubEnv("PATH", emptyPath);
      await tracker.edited(id, root, ["app.ts"]);
      vi.unstubAllEnvs();
      await tracker.refreshAll();
      expect(probe).toHaveBeenCalledTimes(1);
      expect(tracker.files(id)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
      probe.mockRestore();
    }
  });

  it("drops files that are committed, reverted or ignored", async () => {
    const { root, sessions, fake, tracker } = setup();
    const id = sessions[0]!.id;
    mkdirSync(join(root, "dist"));
    writeFileSync(join(root, "dist/out.js"), "built\n");
    writeFileSync(join(root, "app.ts"), "changed\n");
    writeFileSync(join(root, "style.css"), "body { color: red }\n");
    await tracker.edited(id, root, ["dist/out.js", "app.ts", "style.css"]);
    await tracker.reconcile(root);
    expect(fake.byId.get(id)?.changes?.files).toBe(2);
    execFileSync("git", ["-C", root, "commit", "-qm", "In a terminal", "--", "app.ts"]);
    execFileSync("git", ["-C", root, "checkout", "--", "style.css"]);
    await tracker.reconcile(root);
    expect(fake.byId.get(id)?.changes).toBeUndefined();
    expect(fake.saved.has(id)).toBe(false);
  });

  it("keeps a file edited while Git was being asked", async () => {
    const root = gitRepo();
    roots.push(root);
    const session = agent(root);
    const fake = host([session]);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((done) => (release = done));
    // Git answers from before the edit, and only after the edit was recorded.
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status") {
        const answer = await runGit(cwd, args, options);
        await gate;
        return answer;
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    writeFileSync(join(root, "app.ts"), "first\n");
    await tracker.edited(session.id, root, ["app.ts"]);
    const first = tracker.reconcile(root);
    await new Promise((done) => setTimeout(done, 50));
    writeFileSync(join(root, "style.css"), "late\n");
    await tracker.edited(session.id, root, ["style.css"]);
    release();
    await first;
    expect(
      tracker
        .files(session.id)
        ?.files.map((file) => file.path)
        .sort(),
    ).toEqual(["app.ts", "style.css"]);
  });

  it("credits a file a command changed during the turn to that session", async () => {
    const { root, sessions, fake, tracker } = setup();
    const id = sessions[0]!.id;
    await turn(tracker, fake, id, () => writeFileSync(join(root, "style.css"), "p {}\n"));
    expect(tracker.files(id)?.files.map((file) => file.path)).toEqual(["style.css"]);
    expect(fake.byId.get(id)?.changes?.files).toBe(1);
  });

  it("does not claim a later chat's shell edit in a delayed final scan", async () => {
    const root = gitRepo();
    roots.push(root);
    const first = agent(root);
    const second = agent(root);
    const fake = host([first, second]);
    let didStart: () => void = () => undefined;
    const scanning = new Promise<void>((resolve) => (didStart = resolve));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let scans = 0;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status" && ++scans === 2) {
        didStart();
        await gate;
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    const firstWorking = { ...first, status: "working", turnId: "first" } as const;
    fake.byId.set(first.id, firstWorking);
    await tracker.observe(first, firstWorking);
    writeFileSync(join(root, "first.ts"), "first\n");
    await tracker.edited(first.id, root, ["first.ts"]);
    const firstDone = { ...firstWorking, status: "done" } as const;
    fake.byId.set(first.id, firstDone);
    const firstEnded = tracker.observe(firstWorking, firstDone);
    try {
      await scanning;
      await turn(tracker, fake, second.id, async () => {
        writeFileSync(join(root, "app.ts"), "second\n");
        release();
        await firstEnded;
      });
      expect(tracker.files(first.id)?.files.map((file) => file.path)).toEqual(["first.ts"]);
      expect(tracker.files(second.id)?.files.map((file) => file.path)).toEqual(["app.ts"]);
    } finally {
      release();
    }
  });

  it("does not claim a later chat's shell edit that beats its start snapshot", async () => {
    const root = gitRepo();
    roots.push(root);
    const first = agent(root);
    const second = agent(root);
    const fake = host([first, second]);
    let didStart: () => void = () => undefined;
    const scanning = new Promise<void>((resolve) => (didStart = resolve));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let scans = 0;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status" && ++scans === 2) {
        didStart();
        await gate;
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    const firstWorking = { ...first, status: "working", turnId: "first" } as const;
    fake.byId.set(first.id, firstWorking);
    await tracker.observe(first, firstWorking);
    writeFileSync(join(root, "first.ts"), "first shell edit\n");
    const firstDone = { ...firstWorking, status: "done" } as const;
    fake.byId.set(first.id, firstDone);
    const firstEnded = tracker.observe(firstWorking, firstDone);
    try {
      await scanning;
      const secondWorking = { ...second, status: "working", turnId: "pending:second" } as const;
      fake.byId.set(second.id, secondWorking);
      await tracker.beforeTurn(secondWorking);
      writeFileSync(join(root, "app.ts"), "second shell edit\n");
      release();
      await firstEnded;
      const secondDone = { ...secondWorking, status: "done" } as const;
      fake.byId.set(second.id, secondDone);
      await tracker.observe(secondWorking, secondDone);
      expect({
        first: tracker
          .files(first.id)
          ?.files.map((file) => file.path)
          .sort(),
        second: tracker.files(second.id)?.files.map((file) => file.path) ?? null,
      }).toEqual({ first: ["first.ts"], second: ["app.ts"] });
    } finally {
      release();
    }
  });

  it("does not count a baseline in progress as an overlapping prompt", async () => {
    const root = gitRepo();
    roots.push(root);
    const first = agent(root);
    const second = agent(root);
    const fake = host([first, second]);
    let start: () => void = () => undefined;
    const started = new Promise<void>((resolve) => (start = resolve));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let scans = 0;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status" && ++scans === 2) {
        start();
        await gate;
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    const firstWorking = { ...first, status: "working", turnId: "pending:first" } as const;
    fake.byId.set(first.id, firstWorking);
    await tracker.beforeTurn(firstWorking);
    writeFileSync(join(root, "first.ts"), "first shell edit\n");
    const secondWorking = { ...second, status: "working", turnId: "pending:second" } as const;
    fake.byId.set(second.id, secondWorking);
    const secondBaseline = tracker.beforeTurn(secondWorking);
    try {
      await started;
      const firstDone = { ...firstWorking, status: "done" } as const;
      fake.byId.set(first.id, firstDone);
      const firstEnded = tracker.observe(firstWorking, firstDone);
      release();
      await secondBaseline;
      writeFileSync(join(root, "app.ts"), "second shell edit\n");
      await firstEnded;
      const secondDone = { ...secondWorking, status: "done" } as const;
      fake.byId.set(second.id, secondDone);
      await tracker.observe(secondWorking, secondDone);
      expect(tracker.files(first.id)?.files.map(({ path }) => path)).toEqual(["first.ts"]);
      expect(tracker.files(second.id)?.files.map(({ path }) => path)).toEqual(["app.ts"]);
    } finally {
      release();
    }
  });

  it("credits a shell edit made after the next chat reads Git status but before it starts", async () => {
    const root = gitRepo();
    roots.push(root);
    const first = agent(root);
    const second = agent(root);
    const fake = host([first, second]);
    let read: () => void = () => undefined;
    const statusRead = new Promise<void>((resolve) => (read = resolve));
    let releaseBaseline: () => void = () => undefined;
    const baselineGate = new Promise<void>((resolve) => (releaseBaseline = resolve));
    let releaseEnd: () => void = () => undefined;
    const endGate = new Promise<void>((resolve) => (releaseEnd = resolve));
    let scans = 0;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      const scan = args[0] === "status" ? ++scans : 0;
      const result = await runGit(cwd, args, options);
      if (scan === 2) {
        read();
        await baselineGate;
      }
      if (scan === 3) await endGate;
      return result;
    });
    trackers.push(tracker);
    const firstWorking = { ...first, status: "working", turnId: "pending:first" } as const;
    const secondWorking = { ...second, status: "working", turnId: "pending:second" } as const;
    fake.byId.set(first.id, firstWorking);
    await tracker.beforeTurn(firstWorking);
    fake.byId.set(second.id, secondWorking);
    const secondBaseline = tracker.beforeTurn(secondWorking);
    try {
      await statusRead;
      writeFileSync(join(root, "first.ts"), "first shell edit\n");
      const firstDone = { ...firstWorking, status: "done" } as const;
      fake.byId.set(first.id, firstDone);
      const firstEnded = tracker.observe(firstWorking, firstDone);
      releaseBaseline();
      await secondBaseline;
      releaseEnd();
      await firstEnded;
      const secondDone = { ...secondWorking, status: "done" } as const;
      fake.byId.set(second.id, secondDone);
      await tracker.observe(secondWorking, secondDone);
      expect({
        first: tracker.files(first.id)?.files.map(({ path }) => path) ?? null,
        second: tracker.files(second.id)?.files.map(({ path }) => path) ?? null,
      }).toEqual({ first: ["first.ts"], second: null });
    } finally {
      releaseBaseline();
      releaseEnd();
    }
  });

  it("keeps the shell baseline when a turn ends in another checkout during capture", async () => {
    const root = gitRepo();
    const otherRoot = gitRepo();
    roots.push(root, otherRoot);
    const session = { ...agent(root), status: "working", turnId: "pending:prompt" } as const;
    const other = agent(otherRoot);
    const fake = host([session, other]);
    let read: () => void = () => undefined;
    const statusRead = new Promise<void>((resolve) => (read = resolve));
    let releaseBaseline: () => void = () => undefined;
    const baselineGate = new Promise<void>((resolve) => (releaseBaseline = resolve));
    let releaseRetry: () => void = () => undefined;
    const retryGate = new Promise<void>((resolve) => (releaseRetry = resolve));
    let scans = 0;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      const result = await runGit(cwd, args, options);
      if (cwd === root && args[0] === "status") {
        if (++scans === 1) {
          read();
          await baselineGate;
        } else {
          await retryGate;
        }
      }
      return result;
    });
    trackers.push(tracker);
    const baseline = tracker.beforeTurn(session);
    try {
      await statusRead;
      await turn(tracker, fake, other.id, () => undefined);
      releaseBaseline();
      await baseline;
      releaseRetry();
      writeFileSync(join(root, "app.ts"), "shell edit after the baseline\n");
      const done = { ...session, status: "done" } as const;
      fake.byId.set(session.id, done);
      await tracker.observe(session, done);
      expect(tracker.files(session.id)?.files.map(({ path }) => path)).toEqual(["app.ts"]);
    } finally {
      releaseBaseline();
      releaseRetry();
    }
  });

  it("sends the prompt when the start snapshot fails", async () => {
    const root = gitRepo();
    roots.push(root);
    const session = agent(root);
    const working = { ...session, status: "working", turnId: "pending:prompt" } as const;
    const fake = host([working]);
    let snapshotStarted = false;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status" && !snapshotStarted) {
        snapshotStarted = true;
        throw new Error("Git unavailable");
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    await tracker.beforeTurn(working);
    expect(snapshotStarted).toBe(true);
    writeFileSync(join(root, "app.ts"), "shell edit without a baseline\n");
    const done = { ...working, status: "done" } as const;
    fake.byId.set(session.id, done);
    await tracker.observe(working, done);
    expect(tracker.files(session.id)).toBeNull();
  });

  it.each(["resolves", "fails"])(
    "keeps a finished chat's shell deletion when a different checkout probe slowly %s",
    async (outcome) => {
      const root = gitRepo();
      const otherRoot = gitRepo();
      roots.push(root, otherRoot);
      const first = agent(root);
      const second = agent(otherRoot);
      const fake = host([first, second]);
      const lookup = deferred<string | null>();
      const workTreeRoot = repositories.workTreeRoot;
      const probe = vi
        .spyOn(repositories, "workTreeRoot")
        .mockImplementation((directory) =>
          directory === otherRoot ? lookup.promise : workTreeRoot(directory),
        );
      const scan = deferred<undefined>();
      const releaseScan = deferred<undefined>();
      let scans = 0;
      const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
        if (cwd === root && args[0] === "status" && ++scans === 2) {
          scan.resolve(undefined);
          await releaseScan.promise;
        }
        return runGit(cwd, args, options);
      });
      trackers.push(tracker);
      try {
        const ended = turn(tracker, fake, first.id, () => unlinkSync(join(root, "app.ts")));
        await scan.promise;
        const working = { ...second, status: "working", turnId: "pending:second" } as const;
        fake.byId.set(second.id, working);
        await tracker.beforeTurn(working);
        releaseScan.resolve(undefined);
        lookup.resolve(outcome === "resolves" ? otherRoot : null);
        await ended;
        expect(
          tracker.files(first.id)?.files.map(({ path, status }) => ({ path, status })),
        ).toEqual([{ path: "app.ts", status: "deleted" }]);
      } finally {
        releaseScan.resolve(undefined);
        lookup.resolve(outcome === "resolves" ? otherRoot : null);
        probe.mockRestore();
      }
    },
  );

  it("credits edits within a turn with a late baseline and excludes a later chat's edit", async () => {
    const root = gitRepo();
    roots.push(root);
    const first = agent(root);
    const second = agent(root);
    const fake = host([first, second]);
    const releaseBaseline = deferred<undefined>();
    const finalScan = deferred<undefined>();
    const releaseFinalScan = deferred<undefined>();
    let scans = 0;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status") {
        const scan = ++scans;
        if (scan === 1) {
          await releaseBaseline.promise;
          return runGit(cwd, args, options);
        }
        if (scan === 2) {
          finalScan.resolve(undefined);
          await releaseFinalScan.promise;
        }
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    const working = { ...first, status: "working", turnId: "pending:first" } as const;
    fake.byId.set(first.id, working);
    try {
      await tracker.beforeTurn(working);
      await new Promise((resolve) => setTimeout(resolve, 10));
      writeFileSync(join(root, "first.ts"), "first edit after dispatch\n");
      await new Promise((resolve) => setTimeout(resolve, 10));
      const done = { ...working, status: "done" } as const;
      fake.byId.set(first.id, done);
      const ended = tracker.observe(working, done);
      releaseBaseline.resolve(undefined);
      // An implementation that skips the final scan must still reach the attribution assertion.
      await Promise.race([
        finalScan.promise,
        ended.then(() => releaseFinalScan.resolve(undefined)),
      ]);
      await turn(tracker, fake, second.id, async () => {
        writeFileSync(join(root, "app.ts"), "second edit\n");
        releaseFinalScan.resolve(undefined);
        await ended;
      });
      expect(tracker.files(first.id)?.files.map(({ path }) => path)).toEqual(["first.ts"]);
      expect(tracker.files(second.id)?.files.map(({ path }) => path)).toEqual(["app.ts"]);
    } finally {
      releaseBaseline.resolve(undefined);
      releaseFinalScan.resolve(undefined);
    }
  });

  it("clears a published change when both chats edit the file before the delayed scan", async () => {
    const root = gitRepo();
    roots.push(root);
    const first = agent(root);
    const second = agent(root);
    const fake = host([first, second]);
    let didStart: () => void = () => undefined;
    const scanning = new Promise<void>((resolve) => (didStart = resolve));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let hold = false;
    const tracker = new SessionChangeTracker(fake, async (cwd, args, options) => {
      if (args[0] === "status" && hold) {
        hold = false;
        didStart();
        await gate;
      }
      return runGit(cwd, args, options);
    });
    trackers.push(tracker);
    const file = join(root, "app.ts");
    writeFileSync(file, "published\n");
    await tracker.edited(first.id, root, ["app.ts"]);
    await publish(tracker, first.id, root, "app.ts");
    expect(tracker.files(first.id)?.files[0]?.pullRequest?.number).toBe(1);
    const working = { ...first, status: "working", turnId: "first" } as const;
    fake.byId.set(first.id, working);
    await tracker.observe(first, working);
    writeFileSync(file, "first chat's shell edit\n");
    const done = { ...working, status: "done" } as const;
    fake.byId.set(first.id, done);
    hold = true;
    const firstEnded = tracker.observe(working, done);
    try {
      await scanning;
      await turn(tracker, fake, second.id, async () => {
        writeFileSync(file, "a different shell edit from the second chat\n");
        release();
        await firstEnded;
      });
      expect(tracker.files(first.id)?.files[0]?.pullRequest).toBeUndefined();
      expect(tracker.files(second.id)).toBeNull();
    } finally {
      release();
    }
  });

  it("clears a published change when another chat reports a tool edit during the final scan", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    const path = "app.ts";
    const file = join(root, path);
    writeFileSync(file, "published\n");
    await tracker.edited(first.id, root, [path]);
    const pull = await publish(tracker, first.id, root, path);
    expect(tracker.files(first.id)?.files[0]?.pullRequest).toEqual(pull);

    const working = { ...first, status: "working", turnId: "first" } as const;
    fake.byId.set(first.id, working);
    await tracker.observe(first, working);
    writeFileSync(file, "first chat changed it by shell\n");

    let scanned: () => void = () => undefined;
    const scanning = new Promise<void>((resolve) => (scanned = resolve));
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const fingerprint = git.fingerprint;
    const scan = vi.spyOn(git, "fingerprint").mockImplementationOnce(async (cwd, name) => {
      const result = await fingerprint(cwd, name);
      scanned();
      await gate;
      return result;
    });
    const done = { ...working, status: "done" } as const;
    fake.byId.set(first.id, done);
    const ended = tracker.observe(working, done);
    try {
      await scanning;
      writeFileSync(file, "second chat changed it with a tool\n");
      await tracker.edited(second.id, root, [path]);
    } finally {
      release();
      await ended;
      scan.mockRestore();
    }
    expect(tracker.files(first.id)?.files).toMatchObject([{ path }]);
    expect(tracker.files(first.id)?.files[0]?.pullRequest).toBeUndefined();
    expect(tracker.files(second.id)?.files).toMatchObject([{ path }]);
  });

  it("clears a PR marker when a shell edit beats the start snapshot", async () => {
    const { root, sessions, fake, tracker } = setup();
    const [session] = sessions as [AgentInfo];
    const path = "app.ts";
    const file = join(root, path);
    writeFileSync(file, "published\n");
    await tracker.edited(session.id, root, [path]);
    await publish(tracker, session.id, root, path);

    const working = { ...session, status: "working", turnId: "fast" } as const;
    fake.byId.set(session.id, working);
    const snapshot = tracker.observe(session, working);
    writeFileSync(file, "fast shell edit\n");
    await snapshot;
    const done = { ...working, status: "done" } as const;
    fake.byId.set(session.id, done);
    await tracker.observe(working, done);

    expect(tracker.files(session.id)?.files[0]?.pullRequest).toBeUndefined();
  });

  it("keeps a PR marker when the working tree still contains the published content", async () => {
    const { root, sessions, tracker } = setup();
    const [session] = sessions as [AgentInfo];
    const path = "new.ts";
    const file = join(root, path);
    writeFileSync(file, "published\n");
    await tracker.edited(session.id, root, [path]);
    const pull = await publish(tracker, session.id, root, path);

    writeFileSync(file, "published\n");
    await tracker.edited(session.id, root, [path]);
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files[0]?.pullRequest).toEqual(pull);

    writeFileSync(file, "unpublished\n");
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files[0]?.pullRequest).toBeUndefined();
  });

  it("keeps an unchanged PR marker when Git auto-refresh is disabled", async () => {
    const { root, sessions, tracker } = setup();
    const [session] = sessions as [AgentInfo];
    const path = "app.ts";
    await runGit(root, ["config", "diff.autoRefreshIndex", "false"]);
    writeFileSync(join(root, path), "published\n");
    await tracker.edited(session.id, root, [path]);
    const pull = await publish(tracker, session.id, root, path);
    expect(tracker.files(session.id)?.files[0]?.pullRequest).toEqual(pull);

    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files[0]?.pullRequest).toEqual(pull);

    writeFileSync(join(root, path), "unpublished\n");
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files[0]?.pullRequest).toBeUndefined();
  });

  it("retries a failed comparison before clearing a PR marker", async () => {
    const { root, sessions, tracker } = setup();
    const [session] = sessions as [AgentInfo];
    const path = "app.ts";
    const file = join(root, path);
    writeFileSync(file, "published\n");
    await tracker.edited(session.id, root, [path]);
    const compare = vi
      .spyOn(git, "changesSincePublication")
      .mockRejectedValue(new Error("Git busy"));
    try {
      const pull = await publish(tracker, session.id, root, path);
      writeFileSync(file, "unpublished\n");
      await tracker.reconcile(root);
      expect(tracker.files(session.id)?.files[0]?.pullRequest).toEqual(pull);
    } finally {
      compare.mockRestore();
    }
    await tracker.reconcile(root);
    expect(tracker.files(session.id)?.files[0]?.pullRequest).toBeUndefined();
  });

  it("clears a PR marker for a captured shell edit while a later tool fingerprint is pending", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    const path = "app.ts";
    const file = join(root, path);
    writeFileSync(file, "published\n");
    await tracker.edited(first.id, root, [path]);
    await publish(tracker, first.id, root, path);

    const working = { ...first, status: "working", turnId: "first" } as const;
    fake.byId.set(first.id, working);
    await tracker.observe(first, working);
    writeFileSync(file, "first chat changed it by shell\n");

    let startedScan: () => void = () => undefined;
    const scanning = new Promise<void>((resolve) => (startedScan = resolve));
    let releaseScan: () => void = () => undefined;
    const scanGate = new Promise<void>((resolve) => (releaseScan = resolve));
    let startedTool: () => void = () => undefined;
    const recording = new Promise<void>((resolve) => (startedTool = resolve));
    let releaseTool: () => void = () => undefined;
    const toolGate = new Promise<void>((resolve) => (releaseTool = resolve));
    const fingerprint = git.fingerprint;
    const scan = vi
      .spyOn(git, "fingerprint")
      .mockImplementationOnce(async (cwd, name) => {
        const result = await fingerprint(cwd, name);
        startedScan();
        await scanGate;
        return result;
      })
      .mockImplementationOnce(async (cwd, name) => {
        const result = await fingerprint(cwd, name);
        startedTool();
        await toolGate;
        return result;
      });
    const done = { ...working, status: "done" } as const;
    fake.byId.set(first.id, done);
    const ended = tracker.observe(working, done);
    let edited: Promise<void> | undefined;
    const reconcile = tracker.reconcile.bind(tracker);
    let startedReconcile: () => void = () => undefined;
    const reconciling = new Promise<void>((resolve) => (startedReconcile = resolve));
    const reconciler = vi.spyOn(tracker, "reconcile").mockImplementationOnce((directory) => {
      startedReconcile();
      return reconcile(directory);
    });
    try {
      await scanning;
      writeFileSync(file, "second chat changed it with a tool\n");
      edited = tracker.edited(second.id, root, [path]);
      await Promise.race([recording, edited]);
      releaseScan();
      await reconciling;
    } finally {
      releaseScan();
      releaseTool();
      await Promise.all([ended, edited]);
      scan.mockRestore();
      reconciler.mockRestore();
    }
    expect(tracker.files(first.id)?.files[0]?.pullRequest).toBeUndefined();
  });

  it.each(["before", "after"])(
    "clears a PR marker when only the later chat edits %s its baseline",
    async (order) => {
      const { root, sessions, fake, tracker } = setup(2);
      const [first, second] = sessions as [AgentInfo, AgentInfo];
      const path = "app.ts";
      const file = join(root, path);
      writeFileSync(file, "published\n");
      await tracker.edited(first.id, root, [path]);
      await publish(tracker, first.id, root, path);

      const working = { ...first, status: "working", turnId: "first" } as const;
      fake.byId.set(first.id, working);
      await tracker.observe(first, working);

      let started: () => void = () => undefined;
      const scanning = new Promise<void>((resolve) => (started = resolve));
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const fingerprint = git.fingerprint;
      const scan = vi.spyOn(git, "fingerprint").mockImplementationOnce(async (cwd, name) => {
        started();
        await gate;
        return fingerprint(cwd, name);
      });
      const done = { ...working, status: "done" } as const;
      fake.byId.set(first.id, done);
      const ended = tracker.observe(working, done);
      try {
        await scanning;
        const secondWorking = { ...second, status: "working", turnId: "second" } as const;
        fake.byId.set(second.id, secondWorking);
        const baseline = tracker.observe(second, secondWorking);
        if (order === "after") await baseline;
        writeFileSync(file, "second chat changed it with a tool\n");
        await tracker.edited(second.id, root, [path]);
        await baseline;
      } finally {
        release();
        await ended;
        scan.mockRestore();
      }
      expect(tracker.files(first.id)?.files[0]?.pullRequest).toBeUndefined();
      expect(tracker.files(second.id)?.files).toMatchObject([{ path }]);
    },
  );

  it("credits no command changes when another session worked at the same time", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    const busy = { ...second, status: "working" as const, turnId: "other" };
    fake.byId.set(second.id, busy);
    await tracker.observe(second, busy);
    await turn(tracker, fake, first.id, () => writeFileSync(join(root, "style.css"), "p {}\n"));
    expect(tracker.files(first.id)).toBeNull();
  });

  it("does not count a turn that already ended as working at the same time", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    // The first chat's turn ended, but its end has not been processed yet.
    const busy = { ...second, status: "working" as const, turnId: "other" };
    fake.byId.set(second.id, busy);
    await tracker.observe(second, busy);
    fake.byId.set(second.id, { ...busy, status: "done" });
    await turn(tracker, fake, first.id, () => writeFileSync(join(root, "style.css"), "p {}\n"));
    expect(tracker.files(first.id)?.files.map((file) => file.path)).toEqual(["style.css"]);
  });

  it("survives a restart", async () => {
    const { root, sessions, fake, tracker } = setup();
    const id = sessions[0]!.id;
    writeFileSync(join(root, "app.ts"), "changed\n");
    await tracker.edited(id, root, ["app.ts"]);
    await tracker.reconcile(root);
    await tracker.close();
    const again = new SessionChangeTracker(host([...fake.byId.values()], fake.saved));
    trackers.push(again);
    expect(again.files(id)?.files.map((file) => file.path)).toEqual(["app.ts"]);
  });

  it("warns both sessions when they change the same file, and waiting holds the queue", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    writeFileSync(join(root, "app.ts"), "first\n");
    await tracker.edited(second.id, root, ["app.ts"]);
    const busy = { ...second, status: "working" as const, turnId: "t" };
    fake.byId.set(second.id, busy);
    writeFileSync(join(root, "app.ts"), "second\n");
    await tracker.edited(first.id, root, ["app.ts"]);
    const warning = fake.byId.get(first.id)?.fileOverlaps?.[0];
    expect(warning).toMatchObject({ sessionId: second.id, path: "app.ts", waiting: false });
    expect(fake.byId.get(second.id)?.fileOverlaps?.[0]).toMatchObject({ sessionId: first.id });
    // A second edit of the same file does not warn again.
    await tracker.edited(first.id, root, ["app.ts"]);
    expect(fake.byId.get(first.id)?.fileOverlaps).toHaveLength(1);

    tracker.answer(first.id, warning!.id, "wait");
    expect(fake.byId.get(first.id)).toMatchObject({ queuePaused: true });
    expect(fake.byId.get(first.id)?.fileOverlaps?.[0]?.waiting).toBe(true);
    const before = fake.byId.get(second.id) as AgentInfo;
    const done = { ...before, status: "done" as const };
    fake.byId.set(second.id, done);
    await tracker.observe(before, done);
    expect(fake.byId.get(first.id)?.queuePaused).toBe(false);
    expect(fake.byId.get(first.id)?.fileOverlaps).toBeUndefined();

    // Keep going dismisses only that session's card.
    const other = fake.byId.get(second.id)?.fileOverlaps?.[0];
    tracker.answer(second.id, other!.id, "dismiss");
    expect(fake.byId.get(second.id)?.fileOverlaps).toBeUndefined();
  });

  it("lets the queue go on when the person stops waiting", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    writeFileSync(join(root, "app.ts"), "x\n");
    await tracker.edited(second.id, root, ["app.ts"]);
    fake.byId.set(second.id, { ...fake.byId.get(second.id)!, status: "working", turnId: "t" });
    await tracker.edited(first.id, root, ["app.ts"]);
    const warning = fake.byId.get(first.id)?.fileOverlaps?.[0];
    tracker.answer(first.id, warning!.id, "wait");
    expect(fake.byId.get(first.id)?.queuePaused).toBe(true);
    tracker.answer(first.id, warning!.id, "dismiss");
    expect(fake.byId.get(first.id)?.queuePaused).toBe(false);
    expect(fake.byId.get(first.id)?.fileOverlaps).toBeUndefined();
  });

  it("does not wait for a session that is not working", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    writeFileSync(join(root, "app.ts"), "x\n");
    await tracker.edited(second.id, root, ["app.ts"]);
    await tracker.edited(first.id, root, ["app.ts"]);
    const warning = fake.byId.get(first.id)?.fileOverlaps?.[0];
    tracker.answer(first.id, warning!.id, "wait");
    expect(fake.byId.get(first.id)?.queuePaused).toBeUndefined();
    expect(fake.byId.get(first.id)?.fileOverlaps).toBeUndefined();
  });

  it("clears a warning once the file is committed", async () => {
    const { root, sessions, fake, tracker } = setup(2);
    const [first, second] = sessions as [AgentInfo, AgentInfo];
    writeFileSync(join(root, "app.ts"), "x\n");
    await tracker.edited(second.id, root, ["app.ts"]);
    await tracker.edited(first.id, root, ["app.ts"]);
    expect(fake.byId.get(first.id)?.fileOverlaps).toHaveLength(1);
    unlinkSync(join(root, "app.ts"));
    execFileSync("git", ["-C", root, "checkout", "--", "app.ts"]);
    await tracker.reconcile(root);
    expect(fake.byId.get(first.id)?.fileOverlaps).toBeUndefined();
    expect(fake.byId.get(second.id)?.fileOverlaps).toBeUndefined();
  });

  it("leaves folders outside Git alone", async () => {
    const folder = mkdtempSync(join(tmpdir(), "concors-plain-"));
    roots.push(folder);
    const session = agent(folder);
    const fake = host([session]);
    const tracker = new SessionChangeTracker(fake);
    trackers.push(tracker);
    writeFileSync(join(folder, "notes.md"), "hi\n");
    await tracker.edited(session.id, folder, ["notes.md"]);
    expect(tracker.files(session.id)).toBeNull();
    expect(fake.byId.get(session.id)?.changes).toBeUndefined();
  });
});
