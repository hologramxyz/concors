import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, constants, existsSync, openSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentOperation } from "@concors/protocol";
import { WorkspaceStore } from "../workspace/store.ts";
import { AgentManager } from "../agents/manager.ts";
import { ProviderRegistry } from "../agents/providers/registry.ts";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import { SupervisorManager } from "./manager.ts";
import {
  EXPLANATION_LIMIT,
  EXPLANATION_VERSION,
  EXPLAIN_CONCURRENCY,
  EXPLANATIONS_KEPT,
  Explanations,
  NO_EXPLANATION,
  QUESTION_BEFORE_WORK,
  cleanExplanation,
  explainPrompt,
  explainTrigger,
  explanationFolder,
  pickLines,
  pickRules,
  providerExplainer,
  repeated,
  withoutClosingQuestion,
  type ExplainContext,
  type ExplainInput,
  type ExplainModel,
} from "./explain.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/**
 * A daemon with Supervisor's own conversation and one chat in a workspace, named "Notes", and the
 * explainer the test gives it.
 */
async function setup(model: ExplainModel, timeoutMs?: number, name: string | null = "Notes") {
  const directory = await mkdtemp(join(tmpdir(), "concors-explain-test-"));
  const store = new WorkspaceStore(join(directory, "workspace.sqlite"));
  const registry = new ProviderRegistry(join(directory, "providers"));
  vi.spyOn(registry, "installed").mockReturnValue(true);
  let manager: SupervisorManager | undefined;
  const agents = new AgentManager(
    store,
    (event) => queueMicrotask(() => manager?.observe(event)),
    () => undefined,
    (cwd, handler, id) => {
      const provider = new TestAgentProvider(handler, id);
      provider.cwd = cwd;
      return provider;
    },
    registry,
    undefined,
    (info) =>
      info.supervisor
        ? {
            mcp: { name: "concors-supervisor", type: "http", url: "http://127.0.0.1:9/mcp" },
            preapproved: true,
          }
        : {},
  );
  const create = () =>
    new SupervisorManager(
      store,
      agents,
      registry,
      () => undefined,
      (command) => store.execute(command, { preserveSelection: true }).result,
      model,
      timeoutMs,
    );
  manager = create();
  const projectId = randomUUID();
  store.execute({
    type: "workspace.command",
    commandId: randomUUID(),
    epoch: store.snapshot().epoch,
    operation: { kind: "project.add", projectId, name: "agent-sandbox", directory },
  });
  const project = store.ensureSupervisor(),
    tab = project.tabs[0]!,
    pane = tab.nodes[0]!;
  const request = (operation: AgentOperation) =>
    agents.request({ type: "agent.request", requestId: randomUUID(), operation });
  const started = await request({
    kind: "start",
    epoch: store.snapshot().epoch,
    expectedVersion: project.version,
    projectId: project.id,
    tabId: tab.id,
    paneId: pane.id,
    provider: "codex",
  });
  expect(started.outcome).toMatchObject({ status: "ok" });
  const source = store.agents().find((a) => a.supervisor)!;
  await expect.poll(() => store.agent(source.id).status).toBe("idle");
  const chat = await agents.startScheduled(
    randomUUID(),
    projectId,
    "claude",
    null,
    name ?? undefined,
  );
  cleanups.push(async () => {
    manager?.close();
    await agents.close();
    registry.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const send = async (text: string) => {
    const sent = await request({ kind: "send", sessionId: chat.id, text });
    expect(sent.outcome).toMatchObject({ status: "ok" });
  };
  const pendingKey = () => `${chat.id}:${store.agent(chat.id).pending[0]!.id}`;
  return {
    store,
    chat,
    source,
    request,
    /** The chat's approval, waiting on the person, and the key that names it. */
    waitForApproval: async (text = "Please approve the haiku write") => {
      await send(text);
      await expect.poll(() => store.agent(chat.id).pending[0]?.kind).toBe("approval");
      return pendingKey();
    },
    /** The chat's question, waiting on the person, and the key that names it. */
    waitForQuestion: async () => {
      await send("Please ask me a question");
      await expect.poll(() => store.agent(chat.id).pending[0]?.kind).toBe("questions");
      return pendingKey();
    },
    /** The chat's failed turn, and the key that names it. */
    waitForFailure: async (text: string) => {
      await send(text);
      await expect.poll(() => store.agent(chat.id).status).toBe("failed");
      return `${chat.id}:failed:${store.agent(chat.id).turnId}`;
    },
    /** A queued instruction behind a running turn, held paused, and the key that names it. */
    waitForPausedQueue: async () => {
      await send("Draft the notes and hold");
      await expect.poll(() => store.agent(chat.id).status).toBe("working");
      const added = await request({
        kind: "queue-add",
        sessionId: chat.id,
        text: "Then add a summary at the top",
      });
      expect(added.outcome).toMatchObject({ status: "ok" });
      const paused = await request({ kind: "queue-pause", sessionId: chat.id, paused: true });
      expect(paused.outcome).toMatchObject({ status: "ok" });
      await expect.poll(() => store.agent(chat.id).queuePaused).toBe(true);
      return `${chat.id}:paused:${store.agent(chat.id).queue![0]!.id}`;
    },
    /** Supervisor's instruction to the chat, as its tools send one. */
    instruct: (text: string) =>
      manager!.control(source.id, {
        operation: { kind: "send", sessionId: chat.id, text, whenBusy: "queue" },
      }),
    explain: (key: string, sessionId = chat.id) =>
      manager!.explain({
        type: "supervisor.request",
        requestId: randomUUID(),
        operation: { kind: "explain", sessionId, key },
      }),
    restart: () => {
      manager!.close();
      manager = create();
    },
  };
}

type Daemon = Awaited<ReturnType<typeof setup>>;
/**
 * The explanation part of a result. The Supervisor's safe or risky judgement rides on the same
 * result (see "the pick and the judgement"); these tests are about the words alone.
 */
const text = (result: Awaited<ReturnType<Daemon["explain"]>>) => {
  if (result.outcome.status !== "ok" || !result.outcome.explanation) return undefined;
  const { pick: _pick, risk: _risk, why: _why, ...explanation } = result.outcome.explanation;
  return explanation;
};

describe("a waiting item's explanation", () => {
  it("is asked for once, as the item starts waiting, saved, and reused", async () => {
    const calls: ExplainInput[] = [];
    const daemon = await setup(async (input) => {
      calls.push(input);
      return {
        text: "**Notes** wants to write a poem in /Users/me/sandbox/poems/today.",
        model: "fake-small",
        costUsd: 0.001,
      };
    });
    const key = await daemon.waitForApproval();
    // Asked for as it started waiting, before anyone opened the card.
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.provider).toBe("claude");
    // Only what waits, the trigger labelled as the person's own, and nothing else of the chat.
    const prompt = calls[0]!.prompt;
    expect(prompt).toContain(
      "Trigger: The person's own message, exactly as written: Please approve the haiku write",
    );
    expect(prompt).toContain("Chat: Notes");
    expect(prompt).toContain("Workspace: agent-sandbox");
    expect(prompt).toContain("Waiting: Approval requested: Allow file changes?");
    expect(prompt).toContain("haiku.txt");
    expect(prompt).toContain(
      "on the card, the person can only allow or decline the request, open the chat, or ask Supervisor about it",
    );
    const first = text(await daemon.explain(key));
    expect(first).toEqual({ key, status: "ready", text: "Notes wants to write a poem in today." });
    // Read again, and after a restart, it is the saved one: never asked twice.
    expect(text(await daemon.explain(key))).toEqual(first);
    daemon.restart();
    expect(text(await daemon.explain(key))).toEqual(first);
    expect(calls).toHaveLength(1);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).toMatchObject({
      status: "ready",
      provider: "claude",
      model: "fake-small",
      costUsd: 0.001,
      version: EXPLANATION_VERSION,
    });
  });

  it("labels Supervisor's instruction as the trigger", async () => {
    const prompts: string[] = [];
    const daemon = await setup(async ({ prompt }) => {
      prompts.push(prompt);
      return { text: "Notes wants to write a file Supervisor asked for.", model: "m" };
    });
    await daemon.instruct("Please approve the haiku write");
    await expect.poll(() => prompts.length).toBe(1);
    expect(prompts[0]).toContain(
      "Trigger: The instruction Supervisor sent to this chat, exactly as written: Please approve the haiku write",
    );
  });

  it("names what a failure was doing, and what a paused queue holds", async () => {
    const prompts: string[] = [];
    const daemon = await setup(async ({ prompt }) => {
      prompts.push(prompt);
      return prompt.includes("Waiting: The turn failed")
        ? { text: "Notes stopped while creating REPORT.md.", model: "m" }
        : { text: "Notes has a message on hold that was not sent.", model: "m" };
    });
    const failed = await daemon.waitForFailure("Create REPORT.md, then fail");
    expect(text(await daemon.explain(failed))).toEqual({
      key: failed,
      status: "ready",
      text: "Notes stopped while creating REPORT.md.",
    });
    expect(prompts[0]).toContain("says what Notes was doing when it stopped");
    const paused = await daemon.waitForPausedQueue();
    expect(text(await daemon.explain(paused))).toEqual({
      key: paused,
      status: "ready",
      text: "Notes has a message on hold that was not sent.",
    });
    const queue = prompts.find((p) => p.includes("Waiting: Its queue is paused"));
    expect(queue).toContain("with 1 queued message not sent yet");
    expect(queue).toContain("- Then add a summary at the top");
    expect(queue).toContain("Never quote or restate the queued messages");
    expect(prompts).toHaveLength(2);
  });

  it("is skipped for a question when it would only restate the question", async () => {
    const calls: ExplainInput[] = [];
    const daemon = await setup(async (input) => {
      calls.push(input);
      return { text: "NONE.", model: "fake-small" };
    });
    const key = await daemon.waitForQuestion();
    expect(text(await daemon.explain(key))).toEqual({ key, status: "skipped" });
    expect(calls[0]?.prompt).toContain("The question is already the card's title");
    expect(calls[0]?.prompt).toContain(`answer exactly ${NO_EXPLANATION}`);
    daemon.restart();
    expect(text(await daemon.explain(key))).toEqual({ key, status: "skipped" });
    expect(calls).toHaveLength(1);
  });

  it("leaves the chat's own conversation untouched", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const daemon = await setup(async () => {
      await held;
      return { text: "Notes wants to write a poem.", model: "fake-small" };
    });
    const key = await daemon.waitForApproval();
    const before = daemon.store.agentConversation(daemon.chat.id).items;
    const agent = daemon.store.agent(daemon.chat.id);
    release();
    expect(text(await daemon.explain(key))?.status).toBe("ready");
    expect(daemon.store.agentConversation(daemon.chat.id).items).toEqual(before);
    const after = daemon.store.agent(daemon.chat.id);
    expect(after.threadId).toBe(agent.threadId);
    expect(after.turnId).toBe(agent.turnId);
    expect(after.pending).toEqual(agent.pending);
    expect(after.revision).toBe(agent.revision);
  });

  it('calls a chat with only its automatic name "This chat", never its provider', async () => {
    const prompts: string[] = [];
    const daemon = await setup(
      async ({ prompt }) => {
        // A chat's short title is asked of the same model; this test is about explanations.
        if (prompt.startsWith("Give a chat a short title")) return { text: "", model: "m" };
        prompts.push(prompt);
        // The first breaks the rule and is asked again; the second still slips, and is fixed.
        return {
          text:
            prompts.length === 1
              ? "Claude Code wants to write a short poem."
              : "Claude wants to write a short poem. You asked for the haiku write.",
          model: "m",
        };
      },
      undefined,
      null,
    );
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))?.text).toBe(
      "This chat wants to write a short poem. You asked for the haiku write.",
    );
    expect(prompts[0]).toContain("A coding chat with no name of its own");
    expect(prompts[0]).toContain('Chat: no name of its own; call it "This chat"');
    expect(prompts[0]).toContain("never by its first message, and never by its provider's name");
    expect(prompts[0]).not.toContain("Chat: New chat");
    expect(prompts[1]).toContain('the provider\'s name where it should say "This chat"');
  });

  it("writes a saved explanation again once its instructions change", async () => {
    let calls = 0;
    const daemon = await setup(async () => {
      calls++;
      return { text: "Notes wants to write a poem.", model: "m" };
    });
    const key = await daemon.waitForApproval();
    await expect.poll(() => calls).toBe(1);
    expect(text(await daemon.explain(key))?.status).toBe("ready");
    daemon.store.saveSupervisorRecord(`explanation:${key}`, {
      status: "ready",
      text: "Claude wants to write a poem.",
      provider: "claude",
      version: EXPLANATION_VERSION - 1,
      at: new Date().toISOString(),
    });
    daemon.restart();
    expect(text(await daemon.explain(key))?.text).toBe("Notes wants to write a poem.");
    expect(calls).toBe(2);
  });

  it("fails without retrying when the model fails", async () => {
    let calls = 0;
    const daemon = await setup(async () => {
      calls++;
      throw new Error("model unavailable");
    });
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))).toEqual({ key, status: "failed" });
    expect(text(await daemon.explain(key))).toEqual({ key, status: "failed" });
    expect(calls).toBe(1);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).toMatchObject({
      status: "failed",
      reason: "model unavailable",
    });
  });

  it("fails without retrying when it takes too long", async () => {
    let calls = 0;
    let aborted = false;
    const daemon = await setup(({ signal }) => {
      calls++;
      signal.addEventListener("abort", () => (aborted = true));
      return new Promise(() => undefined);
    }, 50);
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))).toEqual({ key, status: "failed" });
    expect(aborted).toBe(true);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).toMatchObject({
      status: "failed",
      reason: "timeout",
    });
    daemon.restart();
    expect(text(await daemon.explain(key))).toEqual({ key, status: "failed" });
    expect(calls).toBe(1);
  });

  it("is asked once more when it runs over, then cut at a whole sentence", async () => {
    const prompts: string[] = [];
    const long = `Notes wants to write a poem because you asked it to. ${"It keeps going and going for a while longer. ".repeat(4)}`;
    const daemon = await setup(async ({ prompt }) => {
      prompts.push(prompt);
      return prompts.length === 1
        ? { text: long, model: "fake-small", costUsd: 0.001 }
        : {
            text: "Notes wants to write a poem because you asked it to. It needs your approval to write. Then it stops.",
            model: "fake-small",
            costUsd: 0.002,
          };
    });
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))).toEqual({
      key,
      status: "ready",
      text: "Notes wants to write a poem because you asked it to. It needs your approval to write.",
    });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain(`at most ${EXPLANATION_LIMIT} characters`);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).toMatchObject({
      retried: true,
      costUsd: 0.003,
    });
  });

  it("is asked once more when it repeats the request, and a closing question is left out", async () => {
    const prompts: string[] = [];
    const daemon = await setup(async ({ prompt }) => {
      prompts.push(prompt);
      return {
        text:
          prompts.length === 1
            ? "Notes wants to create haiku.txt. Allow it?"
            : "Notes wants to save a short poem. Allow the file change?",
        model: "m",
      };
    });
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))?.text).toBe("Notes wants to save a short poem.");
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain(
      "It has haiku.txt, a closing question the buttons already ask. Leave out what the person already sees below it",
    );
  });

  it("is not asked again when the first answer fits", async () => {
    let calls = 0;
    const daemon = await setup(async () => {
      calls++;
      return { text: "Notes wants to write a poem because you asked it to.", model: "m" };
    });
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))?.status).toBe("ready");
    expect(calls).toBe(1);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).not.toHaveProperty("retried");
  });

  it("is none for an item that is not waiting, and for Supervisor's own conversation", async () => {
    let calls = 0;
    const daemon = await setup(async () => {
      calls++;
      return { text: "x", model: "m" };
    });
    const key = `${daemon.chat.id}:${randomUUID()}`;
    expect(text(await daemon.explain(key))).toEqual({ key, status: "failed" });
    const own = `${daemon.source.id}:failed:none`;
    expect(text(await daemon.explain(own, daemon.source.id))).toEqual({
      key: own,
      status: "failed",
    });
    expect(calls).toBe(0);
  });

  it("is not held up by folder reads stuck behind a privacy prompt", async () => {
    if (process.platform === "win32") return;
    // Every thread in Node's file pool blocked opening a pipe nobody writes to, as reads under a
    // protected folder wait for the person to answer macOS's prompt.
    const folder = await mkdtemp(join(tmpdir(), "concors-explain-stuck-"));
    const size = Number(process.env["UV_THREADPOOL_SIZE"] ?? 4);
    const pipes = Array.from({ length: size }, (_, i) => join(folder, `pipe-${i}`));
    for (const pipe of pipes) execFileSync("mkfifo", [pipe]);
    const stuck = pipes.map((pipe) => readFile(pipe).catch(() => undefined));
    try {
      // The pool is full: an ordinary asynchronous folder call waits behind the stuck reads.
      const waiting = mkdtemp(join(tmpdir(), "concors-explain-blocked-"));
      const later = await Promise.race([
        waiting.then(() => "made"),
        new Promise((resolve) => setTimeout(() => resolve("waiting"), 300)),
      ]);
      expect(later).toBe("waiting");
      // The explanation's own folder is made and removed at once.
      const own = explanationFolder();
      expect(existsSync(own.path)).toBe(true);
      own.remove();
      expect(existsSync(own.path)).toBe(false);
      // And a whole explanation goes through while the reads stay stuck.
      const records = new Map<string, unknown>();
      const explanations = new Explanations(
        {
          supervisorRecord: (key) => records.get(key),
          saveSupervisorRecord: (key, value) => void records.set(key, value),
          supervisorRecordEntries: () => [],
          deleteSupervisorRecords: () => undefined,
        },
        async () => {
          const used = explanationFolder();
          used.remove();
          return { text: "Notes wants to write a poem.", model: "m" };
        },
      );
      explanations.start("k", "claude", () => ({
        chat: "Notes",
        workspace: "",
        waiting: "Approval requested: Write",
        kind: "approval",
        trigger: "",
        said: "",
      }));
      expect(await explanations.read("k")).toEqual({
        status: "ready",
        text: "Notes wants to write a poem.",
      });
    } finally {
      // A writer on each pipe lets its stuck read finish.
      for (const pipe of pipes)
        closeSync(openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK));
      await Promise.all(stuck);
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("is turned off with CONCORS_EXPLAIN_FAIL=1", async () => {
    vi.stubEnv("CONCORS_EXPLAIN_FAIL", "1");
    await expect(
      providerExplainer({
        provider: "claude",
        prompt: "x",
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("Explanations are turned off");
  });

  it("writes at most two at once, and a waiting one's time starts with its turn", async () => {
    const records = new Map<string, unknown>();
    let live = 0;
    let most = 0;
    const finish: (() => void)[] = [];
    const explanations = new Explanations(
      {
        supervisorRecord: (key) => records.get(key),
        saveSupervisorRecord: (key, value) => void records.set(key, value),
        supervisorRecordEntries: () => [],
        deleteSupervisorRecords: () => undefined,
      },
      async ({ signal }) => {
        live++;
        most = Math.max(most, live);
        try {
          // As the real ones do, a timed-out call stops its process.
          await new Promise<void>((resolve, reject) => {
            finish.push(resolve);
            signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
          });
        } finally {
          live--;
        }
        return { text: "Notes wants to write a poem.", model: "m" };
      },
      // Shorter than the queue's wait: an item that timed out while waiting would show it.
      200,
    );
    const context = () => ({
      chat: "Notes",
      workspace: "",
      waiting: "Approval requested: Write",
      kind: "approval" as const,
      trigger: "",
      said: "",
    });
    // A burst of approvals across five chats.
    for (let i = 0; i < 5; i++) explanations.start(`k${i}`, "claude", context);
    await vi.waitFor(() => expect(live).toBe(EXPLAIN_CONCURRENCY), { timeout: 10_000 });
    // The first two time out; the next two take their places, with clocks of their own.
    await vi.waitFor(
      () => expect((records.get("explanation:k0") as { status: string }).status).toBe("failed"),
      { timeout: 10_000 },
    );
    await vi.waitFor(() => expect(live).toBe(EXPLAIN_CONCURRENCY), { timeout: 10_000 });
    // Answered in time from here on.
    const answer = setInterval(() => finish.shift()?.(), 10);
    await Promise.all([0, 1, 2, 3, 4].map((i) => explanations.read(`k${i}`)));
    clearInterval(answer);
    expect(most).toBe(EXPLAIN_CONCURRENCY);
    expect(EXPLAIN_CONCURRENCY).toBe(2);
    // The last waited through the first ones' timeouts, yet had all its time once its turn came.
    expect((records.get("explanation:k4") as { status: string }).status).toBe("ready");
  });

  it("keeps the newest 500", () => {
    const records = new Map<string, { at: string; status: string }>();
    for (let i = 0; i < EXPLANATIONS_KEPT + 3; i++)
      records.set(`explanation:${i}`, {
        status: "ready",
        at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
      });
    new Explanations(
      {
        supervisorRecord: (key) => records.get(key),
        saveSupervisorRecord: (key, value) => void records.set(key, value as never),
        supervisorRecordEntries: () => [...records].map(([key, value]) => ({ key, value })),
        deleteSupervisorRecords: (keys) => keys.forEach((key) => records.delete(key)),
      },
      null,
    );
    expect(records.size).toBe(EXPLANATIONS_KEPT);
    expect(records.has("explanation:0")).toBe(false);
    expect(records.has(`explanation:${EXPLANATIONS_KEPT + 2}`)).toBe(true);
  });
});

describe("cleanExplanation", () => {
  it("is plain text, file names only, two sentences and 180 characters at most", () => {
    expect(
      cleanExplanation(
        '"**Notes** wants to run `pnpm test` in ~/Documents/sandbox/app.\n\n- It was asked to check the build. If you allow it, the tests run."',
      ),
    ).toBe("Notes wants to run pnpm test in app. It was asked to check the build.");
    const quoted = `Notes wants to create NOTES.md with "round seven." ${"You asked it to make this file, and it is stopped until you say yes. ".repeat(3)}`;
    expect(cleanExplanation(quoted)).toBe(
      'Notes wants to create NOTES.md with "round seven." You asked it to make this file, and it is stopped until you say yes.',
    );
    // Past about 25 words in two sentences, the first is kept when it fits by itself.
    expect(
      cleanExplanation(
        "Notes wants to write a short file in its own working folder, since that was the step it was given. If you approve, it writes the file and moves on to the next step.",
      ),
    ).toBe(
      "Notes wants to write a short file in its own working folder, since that was the step it was given.",
    );
    const cleaned = cleanExplanation(`${"word ".repeat(80)}end.`);
    expect(cleaned.length).toBeLessThanOrEqual(EXPLANATION_LIMIT);
    expect(cleaned.endsWith("…")).toBe(true);
  });

  it("calls the chat by its name and Supervisor by its own", () => {
    expect(
      cleanExplanation(
        'The Release notes chat wants to edit a file because the Supervisor asked. The chat "Release notes" is waiting.',
        "Release notes",
      ),
    ).toBe(
      "Release notes wants to edit a file because Supervisor asked. Release notes is waiting.",
    );
  });
});

describe("an unnamed chat", () => {
  const providers = ["Claude Code", "Claude", "Codex"];
  it('is "This chat" where an answer still names its provider', () => {
    expect(
      cleanExplanation("Claude Code wants to edit a file. You asked Claude to.", "", providers),
    ).toBe("This chat wants to edit a file. You asked this chat to.");
    // A named chat keeps its name, and nothing else is touched.
    expect(cleanExplanation("Claude wants to edit a file.", "Notes", providers)).toBe(
      "Claude wants to edit a file.",
    );
    expect(
      repeated("Codex wants to run a command.", { waiting: "x", chat: "", providers }),
    ).toEqual(['the provider\'s name where it should say "This chat"']);
    expect(
      repeated("This chat wants to run a command.", { waiting: "x", chat: "", providers }),
    ).toEqual([]);
  });
});

describe("explainPrompt", () => {
  const facts = (kind: ExplainContext["kind"], trigger = "", waiting = "x"): ExplainContext => ({
    chat: "Notes",
    workspace: "agent-sandbox",
    waiting,
    kind,
    trigger: explainTrigger({ kind: "person" }, trigger),
    said: "",
  });

  it("gives the model the rules and only what waits, its trigger and the last message", () => {
    const prompt = explainPrompt(facts("approval", "create REPEAT.md"));
    expect(prompt).toContain(
      "Trigger: The person's own message, exactly as written: create REPEAT.md",
    );
    expect(prompt).not.toContain("The chat's last message:");
    expect(prompt).toContain("at most two sentences and about 25 words");
    expect(prompt).toContain(`At most ${EXPLANATION_LIMIT} characters`);
    expect(prompt).toContain('"Notes", never "the Notes chat" or "the chat Notes"');
    expect(prompt).toContain('"Supervisor" alone');
    expect(prompt).toContain("state why only if the trigger below says why");
    expect(prompt).toContain("Never say what happens next");
    expect(prompt).toContain("never name or restate what is waiting");
    expect(prompt).toContain("Never end with a question: the card's buttons already ask it");
    expect(prompt).toContain("never quote or restate the content shown in the request box");
    expect(prompt).not.toContain(NO_EXPLANATION);
    expect(explainPrompt(facts("failure"))).toContain("Trigger: none given");
  });

  it("offers each kind only the card's own actions", () => {
    expect(explainPrompt(facts("question"))).toContain(
      "the person can only answer the question, open the chat, or ask Supervisor about it",
    );
    expect(explainPrompt(facts("failure"))).toContain(
      "the person can only open the chat, or ask Supervisor about it",
    );
    expect(explainPrompt(facts("paused"))).toContain(
      "say that Notes's queued messages are on hold and were not sent",
    );
  });
});

describe("repeated", () => {
  it("finds what the card already shows, and what each kind gets wrong", () => {
    const approval = {
      waiting: "Approval requested: Write\n/Users/me/x/PLAIN8.md",
      kind: "approval" as const,
    };
    expect(repeated("Notes wants to write PLAIN8.md directly.", approval)).toEqual([
      "PLAIN8.md",
      '"directly"',
    ]);
    expect(repeated('Notes wants to write "round nine." Allow it?', approval)).toEqual([
      "quoted content from the request",
      "a closing question the buttons already ask",
    ]);
    expect(repeated("Notes wants to save a file because you asked.", approval)).toEqual([]);
    const question = {
      waiting:
        "Question for the person: Should this week's release notes list fixes or features first? (options: Fixes first, Features first)",
    };
    expect(
      repeated("Notes asks whether release notes should list fixes or features first.", question),
    ).toEqual(["the question"]);
    const failure = {
      waiting: "The turn failed with this error: exit 143",
      kind: "failure" as const,
      trigger: "The person's own message, exactly as written: Create TIDY9B.md",
    };
    expect(repeated("Notes's turn failed before it finished.", failure)).toEqual([
      "nothing of what it was doing (say it stopped while working on TIDY9B.md)",
    ]);
    expect(repeated("Notes stopped while creating TIDY9B.md.", failure)).toEqual([]);
  });

  it("leaves a closing question out, but never the only sentence", () => {
    expect(withoutClosingQuestion("Notes wants to write a file. Allow the file changes?")).toBe(
      "Notes wants to write a file.",
    );
    expect(withoutClosingQuestion("May Notes write the file?")).toBe("May Notes write the file?");
  });
});

describe("the pick and the judgement", () => {
  it("drops a cached pick after another device has answered the question", async () => {
    const daemon = await setup(async () => ({
      text: "NONE\nPICK: Blue\nRISK: safe - a color choice",
      model: "fake-small",
    }));
    const key = await daemon.waitForQuestion();
    expect((await daemon.explain(key)).outcome).toMatchObject({
      status: "ok",
      explanation: { pick: "Blue" },
    });
    const pending = daemon.store.agent(daemon.chat.id).pending[0];
    if (!pending) throw new Error("Expected an open question");
    await daemon.request({
      kind: "respond",
      sessionId: daemon.chat.id,
      pendingId: pending.id,
      answers: { color: ["Blue"] },
    });
    await expect.poll(() => daemon.store.agent(daemon.chat.id).pending).toHaveLength(0);
    const { outcome } = await daemon.explain(key);
    expect(outcome).toMatchObject({ status: "ok", explanation: { key } });
    expect(outcome).not.toHaveProperty("explanation.pick");
  });

  it("are read off the answer's last two lines, which the explanation leaves out", () => {
    expect(
      pickLines(
        "It wants to run the tests.\nPICK: Allow once.\nRISK: safe - it only runs the tests",
      ),
    ).toEqual({
      text: "It wants to run the tests.",
      pick: "allow",
      risk: "safe",
      why: "It only runs the tests.",
    });
    expect(pickLines('NONE\nPICK: "Blue"\nRISK: risky — not sure')).toEqual({
      text: "NONE",
      pick: "Blue",
      risk: "risky",
      why: "Not sure.",
    });
    // An answer without them has neither.
    expect(pickLines("It wants to run the tests.")).toEqual({ text: "It wants to run the tests." });
  });
  it("are asked for approvals and questions, never for a failure or a paused queue", () => {
    const context: ExplainContext = {
      chat: "Game QA",
      workspace: "",
      waiting: "Approval requested: Allow command execution?\npnpm test",
      kind: "approval",
      trigger: "",
      said: "",
    };
    expect(explainPrompt(context)).toContain(pickRules("approval"));
    // A question with choices: the pick among them. One with none: the answer Supervisor would give.
    const choices = "Question for the person: Which color? (options: Blue, Red)";
    expect(explainPrompt({ ...context, kind: "question", waiting: choices })).toContain(
      pickRules("question"),
    );
    const open = {
      ...context,
      kind: "question" as const,
      waiting: "Question for the person: Which branch name?",
    };
    expect(explainPrompt(open)).toContain(pickRules("question", true));
    expect(explainPrompt(open)).toContain("ANSWER:");
    expect(explainPrompt(open)).not.toContain("PICK:");
    expect(explainPrompt({ ...context, kind: "failure" })).not.toContain("PICK:");
    expect(explainPrompt({ ...context, kind: "paused" })).not.toContain("PICK:");
  });
  it("read a suggested answer off its own line, never NONE", () => {
    expect(
      pickLines("It needs a branch name.\nANSWER: feature/cart-total\nRISK: safe - an answer"),
    ).toEqual({
      text: "It needs a branch name.",
      answer: "feature/cart-total",
      risk: "safe",
      why: "An answer.",
    });
    expect(pickLines("Hm.\nANSWER: NONE")).toEqual({ text: "Hm." });
    expect(pickLines(`ANSWER: ${"x".repeat(400)}`).answer).toHaveLength(300);
  });
});

describe("a question asked before any work", () => {
  const store = () => {
    const records = new Map<string, unknown>();
    return {
      supervisorRecord: (key: string) => records.get(key),
      saveSupervisorRecord: (key: string, value: unknown) => void records.set(key, value),
      supervisorRecordEntries: () => [],
      deleteSupervisorRecords: () => undefined,
    };
  };
  const answer = {
    text: "This chat is paused and has not started any work yet.\nANSWER: Winter update\nRISK: safe - an answer to its question",
    model: "m",
  };
  const question = {
    chat: "Release editor",
    workspace: "",
    waiting: "Question for the person: What should the release be called?",
    kind: "question" as const,
    trigger: "",
    said: "",
  };

  it("says plainly that it has a question before it starts, and keeps Supervisor's answer", async () => {
    const explanations = new Explanations(store(), async () => answer);
    explanations.start("k", "claude", () => ({ ...question, started: false }));
    expect(await explanations.read("k")).toMatchObject({
      status: "ready",
      text: QUESTION_BEFORE_WORK,
      answer: "Winter update",
      risk: "safe",
    });
    expect(QUESTION_BEFORE_WORK).toBe("It has a question for you before it starts.");
  });

  it("keeps the model's words once the chat has worked, or where that is not known", async () => {
    for (const started of [true, undefined]) {
      const explanations = new Explanations(store(), async () => ({
        ...answer,
        text: "Release editor wants a name for the release.\nANSWER: Winter update\nRISK: safe - an answer to its question",
      }));
      explanations.start("k", "claude", () => ({ ...question, started }));
      expect(await explanations.read("k")).toMatchObject({
        status: "ready",
        text: "Release editor wants a name for the release.",
      });
    }
  });

  it("is still left out when the model would only restate the question", async () => {
    const explanations = new Explanations(store(), async () => ({
      ...answer,
      text: `${NO_EXPLANATION}\nANSWER: Winter update\nRISK: safe - an answer to its question`,
    }));
    explanations.start("k", "claude", () => ({ ...question, started: false }));
    expect(await explanations.read("k")).toMatchObject({ status: "skipped" });
  });

  it("leaves approvals as the model words them", async () => {
    const explanations = new Explanations(store(), async () => ({
      text: "Notes wants to write a poem.",
      model: "m",
    }));
    explanations.start("k", "claude", () => ({
      ...question,
      kind: "approval",
      waiting: "Approval requested: Write",
      started: false,
    }));
    expect(await explanations.read("k")).toMatchObject({
      status: "ready",
      text: "Notes wants to write a poem.",
    });
  });
});
