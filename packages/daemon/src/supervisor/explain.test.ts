import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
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
  cleanExplanation,
  NO_EXPLANATION,
  explainPrompt,
  explainTrigger,
  pickLines,
  pickRules,
  repeated,
  withoutClosingQuestion,
  type ExplainInput,
  type ExplainModel,
} from "./explain.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

/** A daemon with the Supervisor's own conversation open, and the explainer the test gives it. */
async function setup(model: ExplainModel, timeoutMs?: number) {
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
  cleanups.push(async () => {
    manager?.close();
    await agents.close();
    registry.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  /** Its own approval, waiting on the person, and the key that names it. */
  const waitForApproval = async () => {
    const sent = await request({
      kind: "send",
      sessionId: source.id,
      text: "Please approve the haiku write",
    });
    expect(sent.outcome).toMatchObject({ status: "ok" });
    await expect.poll(() => store.agent(source.id).pending[0]?.kind).toBe("approval");
    return `${source.id}:${store.agent(source.id).pending[0]!.id}`;
  };
  /** Its own question, waiting on the person, and the key that names it. */
  const waitForQuestion = async () => {
    const sent = await request({
      kind: "send",
      sessionId: source.id,
      text: "Please ask me a question",
    });
    expect(sent.outcome).toMatchObject({ status: "ok" });
    await expect.poll(() => store.agent(source.id).pending[0]?.kind).toBe("questions");
    return `${source.id}:${store.agent(source.id).pending[0]!.id}`;
  };
  const explain = (key: string) =>
    manager!.explain({
      type: "supervisor.request",
      requestId: randomUUID(),
      operation: { kind: "explain", sessionId: source.id, key },
    });
  return {
    store,
    source,
    waitForApproval,
    waitForQuestion,
    explain,
    restart: () => {
      manager!.close();
      manager = create();
    },
  };
}

/** The explanation alone: its pick and judgement are the status tests' (see risk.test.ts). */
const text = (result: Awaited<ReturnType<Awaited<ReturnType<typeof setup>>["explain"]>>) => {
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
        text: "Supervisor wants to write **a poem** in /Users/me/bots/supervisor/poems.",
        model: "fake-small",
        costUsd: 0.001,
      };
    });
    const key = await daemon.waitForApproval();
    // Asked for as it started waiting, before anyone opened the review.
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.provider).toBe("codex");
    // Only what waits, what led to it and what was last said: the request and the instruction.
    expect(calls[0]?.prompt).toContain(
      "Trigger: The person's own message, exactly as written: Please approve the haiku write",
    );
    expect(calls[0]?.prompt).toContain("haiku.txt");
    expect(calls[0]?.prompt).toContain(
      "in the dialog, the person can only allow or decline the request, or ask a bot about it",
    );
    const first = text(await daemon.explain(key));
    expect(first).toEqual({
      key,
      status: "ready",
      text: "Supervisor wants to write a poem in poems.",
    });
    // Read again, and after a restart, it is the saved one: never asked twice.
    expect(text(await daemon.explain(key))).toEqual(first);
    daemon.restart();
    expect(text(await daemon.explain(key))).toEqual(first);
    expect(calls).toHaveLength(1);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).toMatchObject({
      status: "ready",
      provider: "codex",
      model: "fake-small",
      costUsd: 0.001,
    });
  });

  it("is none for a question when it would only restate the question", async () => {
    const calls: ExplainInput[] = [];
    const daemon = await setup(async (input) => {
      calls.push(input);
      return { text: "NONE.", model: "fake-small" };
    });
    const key = await daemon.waitForQuestion();
    expect(text(await daemon.explain(key))).toEqual({ key, status: "skipped" });
    expect(calls[0]?.prompt).toContain("The question is already the dialog's title");
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).toMatchObject({
      status: "skipped",
      version: EXPLANATION_VERSION,
    });
    // Saved as skipped: never asked again, after a restart either.
    daemon.restart();
    expect(text(await daemon.explain(key))).toEqual({ key, status: "skipped" });
    expect(calls).toHaveLength(1);
  });

  it("leaves the agent's own conversation untouched", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const daemon = await setup(async () => {
      await held;
      return { text: "It wants to write haiku.txt.", model: "fake-small" };
    });
    await daemon.waitForApproval();
    const before = daemon.store.agentConversation(daemon.source.id).items;
    const agent = daemon.store.agent(daemon.source.id);
    release();
    const key = `${daemon.source.id}:${agent.pending[0]!.id}`;
    expect(text(await daemon.explain(key))?.status).toBe("ready");
    expect(daemon.store.agentConversation(daemon.source.id).items).toEqual(before);
    const after = daemon.store.agent(daemon.source.id);
    expect(after.threadId).toBe(agent.threadId);
    expect(after.turnId).toBe(agent.turnId);
    expect(after.pending).toEqual(agent.pending);
  });

  it("fails without retrying when the model fails, and the review shows what it did", async () => {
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

  it("is asked for once more with the limit restated when it runs over, then cut at a whole sentence", async () => {
    const prompts: string[] = [];
    const long = `Builder wants to write PLAIN8.md because it was asked to. ${"It keeps going and going for a while longer. ".repeat(4)}`;
    const daemon = await setup(async ({ prompt }) => {
      prompts.push(prompt);
      return prompts.length === 1
        ? { text: long, model: "fake-small", costUsd: 0.001 }
        : {
            text: "Builder wants to write PLAIN8.md because you asked it to. If you agree, the file is written. Then it stops.",
            model: "fake-small",
            costUsd: 0.002,
          };
    });
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))).toEqual({
      key,
      status: "ready",
      text: "Builder wants to write PLAIN8.md because you asked it to. If you agree, the file is written.",
    });
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain(`at most ${EXPLANATION_LIMIT} characters`);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).toMatchObject({
      retried: true,
      costUsd: 0.003,
      version: EXPLANATION_VERSION,
    });
  });

  it("is asked for once more when it runs past about 25 words, even under 180 characters", async () => {
    const prompts: string[] = [];
    const daemon = await setup(async ({ prompt }) => {
      prompts.push(prompt);
      return {
        text:
          prompts.length === 1
            ? "Supervisor is a bot and it is so very keen to go and do the one small thing it was asked to do for you now so it is a bit long."
            : "Supervisor wants to save a file because you asked it to.",
        model: "m",
      };
    });
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))?.text).toBe(
      "Supervisor wants to save a file because you asked it to.",
    );
    expect(prompts).toHaveLength(2);
  });

  it("is not asked for again when the first answer fits", async () => {
    let calls = 0;
    const daemon = await setup(async () => {
      calls++;
      return { text: "Supervisor wants to write a poem because you asked it to.", model: "m" };
    });
    const key = await daemon.waitForApproval();
    expect(text(await daemon.explain(key))?.status).toBe("ready");
    expect(calls).toBe(1);
    expect(daemon.store.supervisorRecord(`explanation:${key}`)).not.toHaveProperty("retried");
  });

  it("is written again when it was saved under older instructions", async () => {
    let calls = 0;
    const daemon = await setup(async () => {
      calls++;
      return { text: "Supervisor wants to write a poem.", model: "m" };
    });
    const key = await daemon.waitForApproval();
    await expect.poll(() => calls).toBe(1);
    expect(text(await daemon.explain(key))?.status).toBe("ready");
    // As saved before the limits changed: no version.
    daemon.store.saveSupervisorRecord(`explanation:${key}`, {
      status: "ready",
      text: "The Supervisor bot wants to create a new file called haiku.txt containing a haiku, because it was told to and do nothing else.",
      provider: "codex",
      at: new Date().toISOString(),
    });
    daemon.restart();
    expect(text(await daemon.explain(key))).toEqual({
      key,
      status: "ready",
      text: "Supervisor wants to write a poem.",
    });
    expect(calls).toBe(2);
  });

  it("is none for an item nobody asked for", async () => {
    const daemon = await setup(async () => ({ text: "x", model: "m" }));
    const key = `${daemon.source.id}:${randomUUID()}`;
    expect(text(await daemon.explain(key))).toEqual({ key, status: "failed" });
  });
});

describe("cleanExplanation", () => {
  it("is plain text, file names only, two sentences and 180 characters at most", () => {
    expect(
      cleanExplanation(
        '"**Builder** wants to run `pnpm test` in ~/Documents/sandbox/app.\n\n- It was asked to check the build. If you allow it, the tests run. Then more."',
      ),
    ).toBe("Builder wants to run pnpm test in app. It was asked to check the build.");
    // A stop inside a closing quote still ends its sentence, so the cut falls between them, and
    // a second sentence that runs over the limit is left out whole.
    const quoted = `Checker wants to create HANDOFF7B.md with "round seven." ${"Painter asked it to make this file directly, and it is stopped until you say yes. ".repeat(3)}`;
    expect(cleanExplanation(quoted)).toBe(
      'Checker wants to create HANDOFF7B.md with "round seven." Painter asked it to make this file directly, and it is stopped until you say yes.',
    );
    expect(
      cleanExplanation(
        `Checker wants to write HANDOFF8.md because Painter asked it to. Then it goes on ${"and on ".repeat(20)}until the end.`,
      ),
    ).toBe("Checker wants to write HANDOFF8.md because Painter asked it to.");
    // Past about 25 words in two sentences, the first is kept when it fits by itself.
    expect(
      cleanExplanation(
        "Builder wants to write a short test file in its own working folder, since that was the step it was given. If you approve, it writes the file and moves on to the next step.",
      ),
    ).toBe(
      "Builder wants to write a short test file in its own working folder, since that was the step it was given.",
    );
    const long = `${"word ".repeat(80)}end.`;
    const cleaned = cleanExplanation(long);
    expect(cleaned.length).toBeLessThanOrEqual(EXPLANATION_LIMIT);
    expect(cleaned.endsWith("…")).toBe(true);
  });

  it("calls a bot by its name alone", () => {
    expect(
      cleanExplanation(
        "The Checker bot wants to write HANDOFF8.md because the bot Painter asked it to. The Supervisor saw it.",
      ),
    ).toBe("Checker wants to write HANDOFF8.md because Painter asked it to. Supervisor saw it.");
  });

  it("gives the model only what waits, its exact trigger and the last message", () => {
    const prompt = explainPrompt({
      bot: "Builder",
      place: 'a chat named "Notes"',
      waiting: "Approval requested: Write",
      kind: "approval",
      trigger: explainTrigger({ kind: "handoff", from: "Checker" }, "create REPEAT.md"),
      said: "",
    });
    expect(prompt).toContain("Bot: Builder");
    expect(prompt).toContain(
      "Trigger: The hand-off request Checker sent, exactly as written: create REPEAT.md",
    );
    expect(prompt).not.toContain("The agent's last message:");
    // A reason only when it is given, and no action the dialog lacks.
    expect(prompt).toContain(
      "state why only if the trigger or the agent's last message below says why; otherwise leave the reason out",
    );
    expect(prompt).toContain("Never guess, infer or invent a reason");
    expect(prompt).toContain("never say what the bot will do with an answer, a file or a result");
    expect(prompt).toContain(
      "never call something a test, a draft or an example unless the facts do",
    );
    expect(prompt).toContain(
      "the person can only allow or decline the request, or ask a bot about it",
    );
    expect(prompt).toContain("Never describe, suggest or promise any other action");
    expect(prompt).not.toContain(NO_EXPLANATION);
    // An error is said in everyday words, never quoted.
    expect(prompt).toContain("Never quote an error message");
    // Short and even, by name, nothing the request box already shows.
    expect(prompt).toContain("at most two sentences and about 25 words");
    expect(prompt).toContain('"Builder", never "the Builder bot" or "the bot Builder"');
    expect(prompt).toContain("never name or restate what is waiting");
    expect(prompt).toContain('"and do nothing else"');
    expect(prompt).toContain(`At most ${EXPLANATION_LIMIT} characters`);
  });
});

describe("repeated", () => {
  it("finds what the request box already shows", () => {
    const approval = { waiting: "Approval requested: Write\n/Users/me/bots/x/PLAIN8.md" };
    expect(repeated("Builder wants to write PLAIN8.md directly.", approval)).toEqual([
      "PLAIN8.md",
      '"directly"',
    ]);
    expect(repeated("Builder wants to save a test file because you asked.", approval)).toEqual([]);
    const question = {
      waiting:
        "Question for the person: Should this week's release notes list fixes or features first? (options: Fixes first, Features first)",
    };
    expect(
      repeated(
        "Supervisor asks whether release notes should list fixes or features first.",
        question,
      ),
    ).toEqual(["the question"]);
    expect(repeated("Supervisor needs your choice before it goes on.", question)).toEqual([]);
  });
});

describe("an explanation's trigger", () => {
  it("is labelled by who wrote it, and says there is none when there is none", () => {
    expect(explainTrigger({ kind: "person" }, " Write a haiku ")).toBe(
      "The person's own message, exactly as written: Write a haiku",
    );
    expect(explainTrigger({ kind: "instruction", from: "Builder" }, "Run the tests")).toBe(
      "The instruction Builder sent, exactly as written: Run the tests",
    );
    expect(explainTrigger({ kind: "person" }, "  ")).toBe("");
    expect(
      explainPrompt({
        bot: "Scribe",
        place: "its own conversation",
        waiting: "The turn failed with this error: exit 143",
        kind: "failure",
        trigger: "",
        said: "",
      }),
    ).toContain("Trigger: none given");
  });

  it("offers a question no explanation when it would only restate the question", () => {
    const prompt = explainPrompt({
      bot: "Scribe",
      place: "its own conversation",
      waiting: "Question for the person: Which color? (options: Red, Blue)",
      kind: "question",
      trigger: explainTrigger({ kind: "person" }, "Please ask me a question"),
      said: "",
    });
    expect(prompt).toContain("The question is already the dialog's title");
    expect(prompt).toContain(`answer exactly ${NO_EXPLANATION}`);
    expect(prompt).toContain("the person can only answer the question, or ask a bot about it");
  });
});

describe("sharper failure and approval explanations", () => {
  const facts = (kind: "approval" | "failure", trigger: string) => ({
    bot: "Tidy",
    place: "its own conversation",
    waiting:
      kind === "approval"
        ? "Approval requested: Allow file changes?\nWrite TIDY9B.md"
        : "The turn failed with this error: Claude Code process exited with code 143",
    kind,
    trigger: explainTrigger({ kind: "person" }, trigger),
    said: "",
  });
  it("tells the model what a failure was doing, and what an approval must not say", () => {
    const failure = explainPrompt(facts("failure", "Create a file named TIDY9B.md"));
    expect(failure).toContain("says what Tidy was doing when it stopped");
    expect(failure).toContain('such as "Tidy stopped while creating REPORT.md."');
    expect(failure).toContain('Never a generic "its turn failed"');
    const approval = explainPrompt(facts("approval", "Create a file named TIDY9B.md"));
    expect(approval).toContain('never end with a question such as "Allow the file changes?"');
    expect(approval).toContain("Never quote or restate the content shown in the request box");
    expect(approval).not.toContain("says what Tidy was doing");
  });

  it("asks again when a failure says nothing of what it was doing", () => {
    const failure = facts("failure", "Create a file named TIDY9B.md with one line");
    expect(repeated("Tidy's turn failed and stopped before it finished.", failure)).toEqual([
      "nothing of what it was doing (say it stopped while working on TIDY9B.md)",
    ]);
    expect(repeated("Tidy stopped while creating TIDY9B.md.", failure)).toEqual([]);
  });

  it("asks again when an approval quotes the request or ends asking what the buttons ask", () => {
    const approval = facts("approval", "Create a file named TIDY9B.md");
    expect(
      repeated('Tidy wants to write a one-line file saying "round nine." Allow it?', approval),
    ).toEqual(["quoted content from the request", "a closing question the buttons already ask"]);
    expect(repeated("Tidy wants permission to write a one-line file.", approval)).toEqual([]);
  });

  it("leaves an approval's closing question out, but never its only sentence", () => {
    expect(
      withoutClosingQuestion("Builder wants to write a one-line file. Allow the file changes?"),
    ).toBe("Builder wants to write a one-line file.");
    expect(withoutClosingQuestion("May Builder write the file?")).toBe(
      "May Builder write the file?",
    );
  });
});

describe("the pick and the judgement", () => {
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
  it("are asked for approvals and questions, never for a failure", () => {
    const context = {
      bot: "Game QA",
      place: "",
      waiting: "Approval requested: Allow command execution?\npnpm test",
      trigger: "",
      said: "",
    };
    expect(explainPrompt({ ...context, kind: "approval" })).toContain(pickRules("approval"));
    expect(explainPrompt({ ...context, kind: "question" })).toContain(pickRules("question"));
    expect(explainPrompt({ ...context, kind: "failure" })).not.toContain("PICK:");
  });
});
