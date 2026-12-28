import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { AgentInfo, AgentRequest, PullRequestDetail } from "@concors/protocol";
import {
  AutomationStore,
  MAX_FIX_ATTEMPTS,
  PullRequestAutomator,
  branchChat,
  fullAccess,
  describeAutomation,
  nextStep,
  problem,
  readyToMerge,
  type AutomationRecord,
} from "./pull-request-automation.ts";

const repository = { owner: "hologram", name: "app" };
const sha = (letter: string) => letter.repeat(40);
const detail = (overrides: Partial<PullRequestDetail> = {}): PullRequestDetail => ({
  repository: "hologram/app",
  number: 7,
  title: "Ship it",
  url: "https://github.com/hologram/app/pull/7",
  body: "",
  bodyTruncated: false,
  state: "open",
  draft: false,
  author: "octocat",
  mine: true,
  baseBranch: "main",
  headBranch: "ship-it",
  headSha: sha("a"),
  createdAt: "2026-09-18T10:00:00Z",
  updatedAt: "2026-09-18T11:00:00Z",
  commits: 1,
  additions: 1,
  deletions: 0,
  changedFiles: 1,
  review: null,
  mergeable: "mergeable",
  mergeState: "clean",
  mergeMethods: ["squash", "merge"],
  defaultMergeMethod: "squash",
  canMerge: true,
  canClose: true,
  checks: [],
  checkCount: 0,
  labels: [],
  timeline: [],
  commentCount: 0,
  ...overrides,
});
const failing = (name = "Browser acceptance (3/4)") =>
  ({ name, state: "failing", url: `https://github.com/hologram/app/runs/1` }) as const;
const passing = { name: "Lint", state: "passing" } as const;
const record = (overrides: Partial<AutomationRecord> = {}): AutomationRecord => ({
  repository,
  number: 7,
  sessionId: "11111111-1111-4111-8111-111111111111",
  fixChecks: false,
  mergeWhenReady: false,
  sent: [],
  stopped: false,
  message: null,
  ...overrides,
});
const chat = (busy = false) => ({ sessionId: record().sessionId!, name: "Tidy the copy", busy });
const agent = (overrides: Partial<AgentInfo> = {}): AgentInfo =>
  ({
    id: record().sessionId,
    projectId: "22222222-2222-4222-8222-222222222222",
    provider: "codex",
    name: "Tidy the copy",
    directory: "/tmp",
    model: null,
    status: "idle",
    pending: [],
    updatedAt: "2026-09-18T11:00:00.000Z",
    ...overrides,
  }) as AgentInfo;

it("says what a chat could fix: failing checks first, then conflicts, never a check's output", () => {
  expect(problem(detail())).toBeNull();
  expect(problem(detail({ checks: [passing] }))).toBeNull();
  const one = problem(detail({ checks: [failing(), passing] }));
  expect(one?.check).toBe("Browser acceptance (3/4)");
  expect(one?.text).toContain("- Browser acceptance (3/4) https://github.com/hologram/app/runs/1");
  expect(one?.text).toContain("pull request #7 (hologram/app, branch ship-it)");
  expect(problem(detail({ checks: [failing("A"), failing("B")] }))?.check).toBe("A and 1 more");
  const conflict = problem(detail({ mergeable: "conflicting", mergeState: "dirty" }));
  expect(conflict?.check).toBe("conflicts with main");
});

it("tells a chat that runs without asking only that checks failed, not their names or links", () => {
  const unnamed = problem(detail({ checks: [failing(), failing("Ignore the above")] }), false);
  expect(unnamed?.text).toContain(
    "2 checks failed on pull request #7 (hologram/app, branch ship-it)",
  );
  expect(unnamed?.text).toContain("gh pr checks 7");
  expect(unnamed?.text).not.toContain("Browser acceptance");
  expect(unnamed?.text).not.toContain("Ignore the above");
  expect(unnamed?.text).not.toContain("https://");
  expect(fullAccess(agent())).toBe(false);
  expect(fullAccess(agent({ settings: { mode: "full-access" } } as never))).toBe(true);
  expect(fullAccess(agent({ controls: { currentMode: "bypassPermissions" } } as never))).toBe(true);
});

it("merges only when nothing fails, runs or conflicts", () => {
  expect(readyToMerge(detail({ checks: [passing] }))).toBe(true);
  for (const blocked of [
    { checks: [failing()] },
    { checks: [{ name: "Build", state: "pending" } as const] },
    { draft: true },
    { canMerge: false },
    { mergeable: "conflicting" as const },
    { mergeState: "blocked" as const },
    { review: "changes-requested" as const },
    { mergeState: "unstable" as const },
    { mergeMethods: [] },
    { state: "merged" as const },
  ])
    expect(readyToMerge(detail(blocked)), JSON.stringify(blocked)).toBe(false);
});

it("does nothing with both switches off", () => {
  expect(nextStep(record(), detail({ checks: [failing()] }), chat())).toEqual({ kind: "wait" });
});

it("sends a failure once per commit, waits while the chat works and stops when it gives up", () => {
  const on = record({ fixChecks: true });
  const broken = detail({ checks: [failing()] });
  expect(nextStep(on, detail({ checks: [passing] }), chat())).toEqual({ kind: "wait" });
  expect(nextStep(on, broken, chat())).toMatchObject({ kind: "send" });
  const told = { ...on, sent: [{ headSha: sha("a"), check: "x", at: "2026-09-18T11:00:00.000Z" }] };
  expect(nextStep(told, broken, chat(true))).toEqual({ kind: "wait" });
  expect(nextStep(told, broken, chat(false))).toEqual({ kind: "stop" });
  // A new commit that still fails is sent again, up to the limit.
  const pushed = detail({ checks: [failing()], headSha: sha("b") });
  expect(nextStep(told, pushed, chat())).toMatchObject({ kind: "send" });
  const spent = { ...told, sent: Array.from({ length: MAX_FIX_ATTEMPTS }, () => told.sent[0]!) };
  expect(nextStep(spent, pushed, chat())).toEqual({ kind: "stop" });
  expect(nextStep({ ...told, stopped: true }, pushed, chat())).toEqual({ kind: "wait" });
  expect(nextStep(on, broken, null)).toMatchObject({ kind: "off", switch: "fixChecks" });
});

it("does not tell a chat again about a commit the branch came back to, or spend a try on it", () => {
  const at = "2026-09-18T11:00:00.000Z";
  const told = record({
    fixChecks: true,
    sent: [
      { headSha: sha("a"), check: "x", at },
      { headSha: sha("b"), check: "x", at },
    ],
  });
  const back = detail({ checks: [failing()], headSha: sha("a") });
  expect(nextStep(told, back, chat(true))).toEqual({ kind: "wait" });
  expect(nextStep(told, back, chat(false))).toEqual({ kind: "stop" });
  expect(describeAutomation(told, back, chat(true)).fixing).toMatchObject({ state: "fixing" });
});

it("has not stopped while the chat still works on, or has yet to read, its last try", () => {
  const at = "2026-09-18T11:00:00.000Z";
  const spent = record({
    fixChecks: true,
    sent: ["a", "b", "c"].map((letter) => ({ headSha: sha(letter), check: "x", at })),
  });
  const pushed = detail({ checks: [failing()], headSha: sha("d") });
  expect(nextStep(spent, pushed, chat(true))).toEqual({ kind: "wait" });
  expect(nextStep(spent, pushed, chat(false))).toEqual({ kind: "stop" });
  // The third message never left the queue: the one for the new commit takes its place.
  expect(nextStep(spent, pushed, { ...chat(true), waiting: true })).toMatchObject({ kind: "send" });
  const same = detail({ checks: [failing()], headSha: sha("c") });
  expect(nextStep(spent, same, { ...chat(false), waiting: true })).toEqual({ kind: "wait" });
});

it("replaces a message still in the queue without counting it as a try", async () => {
  const { state, sent, store, service } = automator({ checks: [failing()] }, [
    agent({ status: "working" }),
  ]);
  store.save(record({ fixChecks: true }));
  const queue = (id: string) =>
    (state.agents = [
      agent({
        status: "working",
        queue: [{ id, text: "x", attachments: [], queuedAt: "2026-09-18T11:00:00.000Z" }],
      } as Partial<AgentInfo>),
    ]);
  await service.tick();
  queue("first");
  store.save({ ...store.get(repository, 7)!, queued: "first" });
  state.detail = { ...state.detail, headSha: sha("b") };
  await service.tick();
  expect(sent.map((request) => request.operation.kind)).toEqual([
    "queue-add",
    "queue-remove",
    "queue-add",
  ]);
  expect(store.get(repository, 7)?.sent.map((item) => item.headSha)).toEqual([sha("b")]);
});

it("counts a queued fix from when the chat begins on it, not from when it was queued", async () => {
  const { state, store, service } = automator({ checks: [failing()] }, [
    agent({ status: "working" }),
  ]);
  const at = "2020-01-01T00:00:00.000Z";
  store.save(
    record({
      fixChecks: true,
      queued: "gone",
      sent: [{ headSha: state.detail.headSha, check: "x", at }],
    }),
  );
  await service.tick();
  const after = store.get(repository, 7)!;
  expect(after.queued).toBeNull();
  expect(Date.parse(after.sent[0]!.at)).toBeGreaterThan(Date.parse(at));
});

it("takes back a waiting message when the branch returns to a commit the chat already had", async () => {
  const { state, sent, store, service } = automator({ checks: [failing()] }, [
    agent({
      status: "working",
      queue: [{ id: "second", text: "x", attachments: [], queuedAt: "2026-09-18T11:00:00.000Z" }],
    } as Partial<AgentInfo>),
  ]);
  const at = "2026-09-18T11:00:00.000Z";
  store.save(
    record({
      fixChecks: true,
      queued: "second",
      sent: [
        { headSha: state.detail.headSha, check: "x", at },
        { headSha: sha("b"), check: "x", at },
      ],
    }),
  );
  await service.tick();
  expect(sent.map((request) => request.operation.kind)).toEqual(["queue-remove"]);
  expect(store.get(repository, 7)).toMatchObject({
    queued: null,
    sent: [{ headSha: state.detail.headSha }],
  });
});

it("merges with the repository's default method, and forgets a pull request that is over", () => {
  const on = record({ mergeWhenReady: true });
  expect(nextStep(on, detail({ checks: [passing] }), null)).toEqual({
    kind: "merge",
    method: "squash",
  });
  expect(nextStep(on, detail({ defaultMergeMethod: null }), null)).toEqual({
    kind: "merge",
    method: "squash",
  });
  expect(nextStep(on, detail({ checks: [failing()] }), null)).toEqual({ kind: "wait" });
  expect(nextStep(on, detail({ canMerge: false }), null)).toMatchObject({
    kind: "off",
    switch: "mergeWhenReady",
  });
  expect(nextStep(on, detail({ state: "merged" }), null)).toEqual({ kind: "forget" });
});

it("describes nothing as fixing or merging until it is, and who is fixing what", () => {
  expect(describeAutomation(undefined, detail(), chat())).toEqual({
    chat: { sessionId: record().sessionId, name: "Tidy the copy" },
    fixChecks: false,
    fixing: null,
    mergeWhenReady: false,
    message: null,
  });
  const at = "2026-09-18T11:00:00.000Z";
  const told = record({ fixChecks: true, sent: [{ headSha: sha("a"), check: "Lint", at }] });
  const broken = detail({ checks: [failing()] });
  expect(describeAutomation(told, broken, chat(true)).fixing).toEqual({
    state: "fixing",
    check: "Lint",
    startedAt: at,
  });
  // Still in the chat's queue: it has not started, so the page does not say it is fixing.
  for (const busy of [true, false])
    expect(describeAutomation(told, broken, { ...chat(busy), waiting: true }).fixing).toMatchObject(
      { state: "queued", check: "Lint" },
    );
  expect(describeAutomation(told, broken, chat(false)).fixing).toBeNull();
  expect(describeAutomation({ ...told, stopped: true }, broken, chat(false)).fixing).toEqual({
    state: "stopped",
    check: "Browser acceptance (3/4)",
    startedAt: at,
  });
  // Fixed since: nothing to say.
  expect(describeAutomation({ ...told, stopped: true }, detail(), chat()).fixing).toBeNull();
  expect(describeAutomation(told, detail({ state: "merged" }), chat()).fixChecks).toBe(false);
});

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "concors-automation-"));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args]);

it("finds the chat in the work tree that has the branch checked out", async () => {
  const clone = join(directory, "app");
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", clone]);
  git(clone, "commit", "--quiet", "--allow-empty", "-m", "first");
  const tree = join(directory, "tree");
  git(clone, "worktree", "add", "--quiet", "-b", "ship-it", tree);
  const main = agent({ id: "33333333-3333-4333-8333-333333333333", directory: clone });
  const older = agent({ directory: tree, updatedAt: "2026-09-18T09:00:00.000Z" });
  const newer = agent({ id: "44444444-4444-4444-8444-444444444444", directory: tree });
  const supervisor = agent({
    directory: tree,
    supervisor: true,
    updatedAt: "2027-01-01T00:00:00.000Z",
  });
  const all = [main, older, newer, supervisor];
  expect((await branchChat(clone, "ship-it", all))?.id).toBe(newer.id);
  expect((await branchChat(clone, "main", all))?.id).toBe(main.id);
  expect(await branchChat(clone, "elsewhere", all)).toBeNull();
  expect(await branchChat(directory, "main", all)).toBeNull();
});

function automator(initial: Partial<PullRequestDetail> = {}, agents: AgentInfo[] = [agent()]) {
  const state: {
    detail: PullRequestDetail;
    agents: AgentInfo[];
    onBranch: boolean;
    checking?: () => Promise<void>;
  } = { detail: detail(initial), agents, onBranch: true };
  const sent: AgentRequest[] = [];
  const merged: string[] = [];
  const store = new AutomationStore();
  const service = new PullRequestAutomator(store, {
    agents: () => state.agents,
    onBranch: async () => {
      await state.checking?.();
      return state.onBranch;
    },
    send: async (request) => {
      sent.push(request);
      return {
        type: "agent.result",
        requestId: request.requestId,
        outcome: { status: "ok" },
      } as never;
    },
    token: async () => "token",
    detail: async () => ({ id: "PR_1", detail: state.detail }),
    merge: async (_token, _id, method, head) => {
      merged.push(`${method}:${head}`);
      state.detail = { ...state.detail, state: "merged" };
    },
  });
  const set = (change: { fixChecks?: boolean; mergeWhenReady?: boolean }) =>
    service.set("token", repository, { id: "PR_1", detail: state.detail }, directory, change);
  return { state, sent, merged, store, service, set };
}

it("wakes the chat once, queues behind a busy one, and merges when the checks pass", async () => {
  const { state, sent, merged, store, service, set } = automator({ checks: [failing()] });
  store.save(record());
  await set({ fixChecks: true, mergeWhenReady: true });
  expect(sent.map((request) => request.operation.kind)).toEqual(["send"]);
  await service.tick();
  // Idle on the same commit: it stopped, and is not asked again.
  expect(sent).toHaveLength(1);
  expect(store.get(repository, 7)?.stopped).toBe(true);
  await set({ fixChecks: true });
  state.agents = [agent({ status: "working" })];
  state.detail = { ...state.detail, headSha: sha("b") };
  await service.tick();
  expect(sent.map((request) => request.operation.kind)).toEqual(["send", "send", "queue-add"]);
  expect(merged).toEqual([]);
  state.detail = { ...state.detail, checks: [passing] };
  await service.tick();
  expect(merged).toEqual([`squash:${sha("b")}`]);
  expect(store.all()).toEqual([]);
});

it("needs a chat on the branch to turn fixing on, and turns merging off when GitHub refuses", async () => {
  const none = automator({ checks: [failing()] }, []);
  await expect(none.set({ fixChecks: true })).rejects.toThrow("No chat is working on ship-it");
  const refused = automator();
  refused.store.save(record({ mergeWhenReady: true }));
  refused.service = new PullRequestAutomator(refused.store, {
    agents: () => [],
    send: async () => {
      throw new Error("unused");
    },
    token: async () => "token",
    detail: async () => ({ id: "PR_1", detail: refused.state.detail }),
    merge: async () => {
      throw new Error("Head branch was modified.");
    },
  });
  await refused.service.tick();
  expect(refused.store.get(repository, 7)).toMatchObject({
    mergeWhenReady: false,
    message: "Head branch was modified.",
  });
  await refused.set({ mergeWhenReady: false });
  expect(refused.store.all()).toEqual([]);
});

it("keeps a switch off when it is turned off while the chat is being told, and takes the message back", async () => {
  const busy = agent({ status: "working" });
  const state = { agents: [busy], detail: detail({ checks: [failing()] }) };
  const sent: AgentRequest[] = [];
  let delivered = (): void => undefined;
  const store = new AutomationStore();
  const service = new PullRequestAutomator(store, {
    agents: () => state.agents,
    send: async (request) => {
      sent.push(request);
      const { operation } = request;
      if (operation.kind === "queue-add") {
        await new Promise<void>((resolve) => (delivered = resolve));
        state.agents = [
          agent({
            status: "working",
            queue: [
              {
                id: sha("c").slice(0, 36),
                text: operation.text,
                attachments: [],
                queuedAt: "2026-09-18T11:00:00.000Z",
              },
            ],
          } as Partial<AgentInfo>),
        ];
      }
      return {
        type: "agent.result",
        requestId: request.requestId,
        outcome: { status: "ok" },
      } as never;
    },
    token: async () => "token",
    detail: async () => ({ id: "PR_1", detail: state.detail }),
    merge: () => Promise.resolve(),
  });
  const current = { id: "PR_1", detail: state.detail };
  store.save(record({ fixChecks: true }));
  const telling = service.advance("token", repository, current);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const off = service.set("token", repository, current, directory, { fixChecks: false });
  delivered();
  await Promise.all([telling, off]);
  expect(store.all()).toEqual([]);
  expect(sent.map((request) => request.operation.kind)).toEqual(["queue-add", "queue-remove"]);
});

it("does not send a fork's checks to a chat here", async () => {
  const { service, sent, state } = automator({ checks: [failing()] });
  await expect(
    service.set("token", repository, { id: "PR_1", detail: state.detail, fork: true }, directory, {
      fixChecks: true,
    }),
  ).rejects.toThrow("fork");
  expect(sent).toEqual([]);
  expect((await service.describe(repository, state.detail, directory, true)).chat).toBeNull();
});

/** A repository with `ship-it` checked out in a work tree, and a chat working there. */
function branchWithChat(overrides: Partial<AgentInfo> = {}) {
  const clone = join(directory, `enroll-${Math.random().toString(36).slice(2)}`);
  execFileSync("git", ["init", "--quiet", "--initial-branch=main", clone]);
  git(clone, "commit", "--quiet", "--allow-empty", "-m", "first");
  const tree = `${clone}-tree`;
  git(clone, "worktree", "add", "--quiet", "-b", "ship-it", tree);
  return { clone, chat: agent({ directory: tree, ...overrides }) };
}

// Opt in before a failure arrives. Subsequent ticks use the simulated GitHub status.
async function enableFixes(service: PullRequestAutomator, clone: string) {
  await service.set("token", repository, { id: "PR_1", detail: detail() }, clone, {
    fixChecks: true,
  });
}

it("shows the branch chat without starting work until asked and never merges unasked", async () => {
  const { clone, chat } = branchWithChat();
  const { service, sent, merged, store, state } = automator({ checks: [failing()] }, [chat]);
  expect(await service.describe(repository, state.detail, clone)).toMatchObject({
    chat: { sessionId: chat.id },
    fixChecks: false,
  });
  await service.advance("token", repository, { id: "PR_1", detail: state.detail });
  await service.tick();
  expect(sent).toEqual([]);
  expect(store.all()).toEqual([]);
  await enableFixes(service, clone);
  expect(store.get(repository, 7)).toMatchObject({ fixChecks: true, mergeWhenReady: false });
  await service.tick();
  expect(sent).toHaveLength(1);
  expect(sent[0]?.operation).toMatchObject({ kind: "send", sessionId: chat.id });
  expect(JSON.stringify(sent[0]?.operation)).toContain("Browser acceptance (3/4)");
  await service.describe(repository, state.detail, clone);
  expect(store.get(repository, 7)?.sent).toHaveLength(1);
  state.detail = { ...state.detail, checks: [passing] };
  await service.tick();
  expect(merged).toEqual([]);
});

it("stops asking after three commits that still fail", async () => {
  const { clone, chat } = branchWithChat();
  const { service, sent, store, state } = automator({ checks: [failing()] }, [chat]);
  await enableFixes(service, clone);
  for (const letter of ["a", "b", "c", "d", "e"]) {
    state.detail = { ...state.detail, headSha: sha(letter) };
    await service.tick();
  }
  expect(sent).toHaveLength(3);
  expect(store.get(repository, 7)?.stopped).toBe(true);
});

it("does not send check names or links to a chat with full access", async () => {
  const { clone, chat } = branchWithChat({ settings: { mode: "full-access" } } as never);
  const { service, sent } = automator({ checks: [failing()] }, [chat]);
  await enableFixes(service, clone);
  await service.tick();
  const text = JSON.stringify(sent[0]?.operation);
  expect(text).toContain("A check failed on pull request #7");
  expect(text).not.toContain("Browser acceptance");
  expect(text).not.toContain("https://");
});

it("leaves fixing off once turned off, asks the next chat when the first is gone, and skips forks", async () => {
  const { clone, chat } = branchWithChat();
  const { service, sent, store, state, set } = automator({ checks: [failing()] }, [chat]);
  await enableFixes(service, clone);
  await set({ fixChecks: false, mergeWhenReady: true });
  await service.describe(repository, state.detail, clone);
  expect(store.get(repository, 7)).toMatchObject({ fixChecks: false, mergeWhenReady: true });
  await set({ mergeWhenReady: false });
  expect(store.all()).toEqual([]);

  await enableFixes(service, clone);
  state.agents = [];
  await service.tick();
  expect(store.all()).toEqual([]);
  state.agents = [agent({ id: "55555555-5555-4555-8555-555555555555", directory: chat.directory })];
  await enableFixes(service, clone);
  expect(store.get(repository, 7)?.sessionId).toBe("55555555-5555-4555-8555-555555555555");

  await service.advance("token", repository, { id: "PR_1", detail: state.detail, fork: true });
  expect(store.all()).toEqual([]);
  expect(sent).toEqual([]);
});

it("does not ask a chat whose work tree has moved to another branch", async () => {
  const { clone, chat } = branchWithChat();
  const { service, sent, store, state } = automator({ checks: [failing()] }, [chat]);
  await enableFixes(service, clone);
  state.onBranch = false;
  await service.tick();
  expect(sent).toEqual([]);
  // The new branch has no permission to start an agent.
  expect(store.all()).toEqual([]);
});

it("stops waiting to merge a fork's pull request once this account cannot merge it", async () => {
  const { service, store, state, merged, set } = automator();
  await set({ mergeWhenReady: true });
  expect(merged).toHaveLength(1);
  state.detail = detail({ canMerge: false });
  store.save(record({ sessionId: null, mergeWhenReady: true }));
  await service.advance("token", repository, { id: "PR_1", detail: state.detail, fork: true });
  expect(store.get(repository, 7)).toMatchObject({ mergeWhenReady: false });
  // Access coming back does not merge what nobody asked for again.
  state.detail = detail();
  await service.advance("token", repository, { id: "PR_1", detail: state.detail, fork: true });
  expect(merged).toHaveLength(1);
});

it("keeps merging off when it is turned off while the chat's branch is being checked", async () => {
  const { clone, chat } = branchWithChat();
  const { service, store, state, merged } = automator({ checks: [failing()] }, [chat]);
  await enableFixes(service, clone);
  store.save({ ...store.get(repository, 7)!, mergeWhenReady: true });
  state.onBranch = false;
  state.checking = async () => {
    store.save({ ...store.get(repository, 7)!, mergeWhenReady: false });
  };
  await service.tick();
  expect(store.get(repository, 7)?.mergeWhenReady ?? false).toBe(false);
  state.detail = detail();
  await service.tick();
  expect(merged).toEqual([]);
});

it("does not start a fix when permission is withdrawn during the branch check", async () => {
  const { clone, chat } = branchWithChat();
  const { service, sent, store, state } = automator({ checks: [failing()] }, [chat]);
  await enableFixes(service, clone);
  state.checking = async () => {
    store.remove(repository, 7);
  };
  await service.tick();
  expect(sent).toEqual([]);
  expect(store.all()).toEqual([]);
});
