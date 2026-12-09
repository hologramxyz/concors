/**
 * EXPLORATION ONLY (explore/design-language, never merged). The daemon behind the design language
 * captures (`capture.record.ts`), adapted from the bots demo daemon (`e2e/demo/daemon.ts`) so every
 * direction is shown the same content. The Supervisor hands a cart bug to Builder, a README to
 * Scribe and a Node check to Checker; all three end up waiting on the person at once, which is
 * what the "Needs you" review needs to show "1 of 3". Builder no longer hands off to Checker, so
 * the three stories never wait on each other.
 *
 * Test-only: its own port and a fresh data folder each run. Scribe's question waits for the capture
 * to say when (`POST /demo/release`).
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createDaemonServer } from "../../packages/daemon/src/server.ts";
import { loadDaemonConfig } from "../../packages/daemon/src/config.ts";
import { TestAgentProvider } from "../../packages/daemon/src/agents/testing/provider.ts";
import { TEMPORARY_FOLDERS } from "../../packages/daemon/src/agents/native-sessions.ts";
import {
  installTestClaudeProfile,
  installTestCodexProfile,
} from "../../packages/daemon/src/terminal/testing/profile.ts";
import { fixtureGitHub } from "../support/github-pull-requests.ts";
import { providerPresets } from "../../packages/protocol/src/provider-presets.ts";

export const DEMO_DAEMON_PORT = 7459;
/** The daemon's home folder, and in it the workspace the story works in, with its bug. */
export const DEMO_HOME = "/tmp/concors-design-language";
export const SANDBOX = join(DEMO_HOME, "agent-sandbox-demo");

type Factory = ConstructorParameters<typeof TestAgentProvider>;

/** Steps that wait for the recording, by name. */
const gates = new Map<string, { open: Promise<unknown>; release: () => void }>();
function gate(name: string) {
  let entry = gates.get(name);
  if (!entry) {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    entry = { open: promise, release: () => resolve(undefined) };
    gates.set(name, entry);
  }
  return entry;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const MODEL = { id: "claude-haiku-5-5", name: "Haiku 5.5" };

const CART = `export function total(items) {
  let sum = 0;
  for (const item of items) sum += item.price;
  return sum;
}
`;
const CART_TEST = `import { test } from "node:test";
import assert from "node:assert/strict";
import { total } from "./cart.js";

test("empty cart is 0", () => assert.equal(total([]), 0));
test("one item", () => assert.equal(total([{ price: 4, qty: 1 }]), 4));
test("total multiplies price by qty", () =>
  assert.equal(total([{ price: 2, qty: 2 }, { price: 3, qty: 2 }]), 10));
`;
const README = `# agent-sandbox-demo

A small cart module: \`total(items)\` adds up price × qty for each item.

\`\`\`js
import { total } from "./cart.js";
total([{ price: 2, qty: 2 }, { price: 3, qty: 2 }]); // 10
\`\`\`

Run the tests with \`node --test\`.
`;

const FAILING = `▶ cart
  ✔ empty cart is 0 (0.4ms)
  ✔ one item (0.1ms)
  ✖ total multiplies price by qty (0.6ms)
    AssertionError: Expected values to be strictly equal:

    6 !== 10

ℹ tests 3
ℹ pass 2
ℹ fail 1`;
const PASSING = `▶ cart
  ✔ empty cart is 0 (0.4ms)
  ✔ one item (0.1ms)
  ✔ total multiplies price by qty (0.2ms)
ℹ tests 3
ℹ pass 3
ℹ fail 0`;

/** The texts the bots send each other and their chats, which pick each conversation's part. */
const ASK = {
  builder: "Fix the total bug in cart.js in agent-sandbox-demo so the tests pass.",
  scribe:
    "Write a README for agent-sandbox-demo. Ask the person first whether they want it short or detailed.",
  fix: "Fix the total bug in cart.js so the tests pass.",
  outline: "Read the project and list what its README should cover.",
  short:
    "Write a short README.md: what the project does, a usage example for total(), and how to run the tests.",
  detailed:
    "Write a detailed README.md: what the project does, usage examples, the API of total(), and how to run the tests.",
  review: "Please review Builder's fix to total() in cart.js in agent-sandbox-demo.",
  node: "Check that agent-sandbox-demo's tests run on this machine's Node.",
};

const REFERENCES = "\n\nConcors references (resolve by ID):\n";

class DemoAgentProvider extends TestAgentProvider {
  private readonly demoTools: Factory[2];
  private step = 0;
  constructor(...args: Factory) {
    super(...args);
    this.demoTools = args[2];
  }

  private async control(operation: Record<string, unknown>): Promise<Record<string, unknown>> {
    const env = this.demoTools?.env;
    if (!env?.CONCORS_CONTROL_URL || !env.CONCORS_CONTROL_TOKEN)
      throw new Error("Demo bot tools unavailable");
    const response = await fetch(env.CONCORS_CONTROL_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.CONCORS_CONTROL_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ operation }),
    });
    if (!response.ok) throw new Error(`Demo control failed: ${await response.text()}`);
    const body = (await response.json()) as { result?: Record<string, unknown> };
    return (body.result ?? body) as Record<string, unknown>;
  }

  private item(item: Record<string, unknown>, started = false) {
    this.emit(started ? "item/started" : "item/completed", { item });
  }

  /** A reply streamed in a few pieces, as a model writes one, then the turn ends. */
  private async say(turnId: string, text: string, end = true, pieces = 6, pace = 90) {
    if (this.turnId !== turnId || this.closed) return;
    const id = `message-${turnId}-${++this.step}`;
    this.item({ id, type: "agentMessage", text: "" }, true);
    const words = text.split(/(?<= )/);
    const chunk = Math.max(1, Math.ceil(words.length / pieces));
    for (let i = 0; i < words.length; i += chunk) {
      this.emit("item/agentMessage/delta", {
        itemId: id,
        delta: words.slice(i, i + chunk).join(""),
      });
      await wait(pace);
    }
    this.item({ id, type: "agentMessage", text });
    if (end) this.finish("completed", turnId);
  }

  private async run(turnId: string, command: string, output: string, exitCode = 0) {
    const id = `command-${turnId}-${++this.step}`;
    this.item({ id, type: "commandExecution", command, cwd: this.cwd, status: "inProgress" }, true);
    await wait(700);
    this.item({
      id,
      type: "commandExecution",
      command,
      cwd: this.cwd,
      aggregatedOutput: output,
      exitCode,
      status: exitCode ? "failed" : "completed",
    });
  }

  private read(turnId: string, path: string, output: string) {
    this.item({ id: `read-${turnId}-${++this.step}`, type: "fileRead", path, output });
  }

  /** Asks to run a command, as Codex does; true once allowed. */
  private async approveCommand(turnId: string, command: string) {
    const itemId = `approval-${turnId}-${++this.step}`;
    this.item({ id: itemId, type: "commandExecution", command, status: "inProgress" }, true);
    const result = await this.onRequest(
      "item/commandExecution/requestApproval",
      { threadId: this.threadId, turnId, itemId, command, cwd: this.cwd },
      itemId,
    );
    return allowed(result);
  }

  /** Asks to write or edit a file, as Claude Code does; true once allowed. */
  private async approveFile(turnId: string, tool: "Write" | "Edit", input: object) {
    const itemId = `file-${turnId}-${++this.step}`;
    const result = await this.onRequest(
      "item/commandExecution/requestApproval",
      { threadId: this.threadId, turnId, itemId, reason: tool, command: JSON.stringify(input) },
      itemId,
    );
    return allowed(result);
  }

  /** Waits for a chat this bot started to end its turn, as a model's wait call would. */
  private async until(sessionId: string, done = (status: string) => status === "done") {
    for (;;) {
      const { sessions } = (await this.control({ kind: "sessions" })) as {
        sessions: { id: string; status: string; pending: number }[];
      };
      const chat = sessions.find((session) => session.id === sessionId);
      if (chat && done(chat.status) && !chat.pending) return;
      await wait(400);
    }
  }

  private async team() {
    const { bots } = (await this.control({ kind: "team" })) as {
      bots: { botId: string; name: string }[];
    };
    const id = (name: string) => {
      const bot = bots.find((entry) => entry.name === name);
      if (!bot) throw new Error(`No bot named ${name}`);
      return bot.botId;
    };
    return id;
  }

  private async startChat(name: string, text: string) {
    const { workspaces } = (await this.control({ kind: "workspaces" })) as {
      workspaces: { id: string; name: string }[];
    };
    const projectId = workspaces.find((w) => w.name === "agent-sandbox-demo")?.id;
    if (!projectId) throw new Error("agent-sandbox-demo is not open");
    const started = (await this.control({
      kind: "start",
      projectId,
      provider: this.provider,
      name,
      open: false,
    })) as { sessionId: string };
    await this.control({ kind: "send", sessionId: started.sessionId, text });
    return started.sessionId;
  }

  /** The Supervisor splits the work: Builder takes the bug, Scribe the README. */
  private async supervisorSplits(turnId: string) {
    const bot = await this.team();
    await wait(600);
    await this.control({ kind: "ask-bot", botId: bot("Builder"), text: ASK.builder });
    await this.control({ kind: "ask-bot", botId: bot("Scribe"), text: ASK.scribe });
    await this.control({ kind: "ask-bot", botId: bot("Checker"), text: ASK.node });
    await this.say(
      turnId,
      "I handed the work to the team:\n\n- **Builder** is fixing the total bug in `cart.js`.\n- **Scribe** is writing the README, and will ask you first whether you want it short or detailed.\n- **Checker** is making sure the tests run on this machine's Node.\n\nI'll keep track and tell you when something needs you.",
    );
  }

  /** Builder fixes the bug in a workspace chat. */
  private async builderFixes(turnId: string) {
    const chat = await this.startChat("Fix cart total", ASK.fix);
    await this.until(chat);
    await this.say(
      turnId,
      "Fixed: `total()` in `cart.js` now multiplies price by qty, and all 3 tests pass.",
    );
  }

  /** The workspace chat Builder started: tests, the one-line fix, tests again. */
  private async fixChat(turnId: string) {
    await wait(500);
    this.read(turnId, "cart.js", CART);
    await wait(500);
    this.read(turnId, "cart.test.js", CART_TEST);
    await wait(400);
    if (!(await this.approveCommand(turnId, "node --test")))
      return this.finish("completed", turnId);
    await this.run(turnId, "node --test", FAILING, 1);
    await this.say(
      turnId,
      "The test expects 10 and gets 6: `total()` adds up each price but ignores `qty`. I'll multiply them.",
      false,
    );
    const edit = {
      file_path: join(this.cwd, "cart.js"),
      old_string: "  for (const item of items) sum += item.price;",
      new_string: "  for (const item of items) sum += item.price * item.qty;",
    };
    if (!(await this.approveFile(turnId, "Edit", edit))) return this.finish("completed", turnId);
    writeFileSync(join(this.cwd, "cart.js"), CART.replace(edit.old_string, edit.new_string));
    this.item({
      id: `change-${turnId}`,
      type: "fileChange",
      changes: [
        {
          path: "cart.js",
          diff: "@@ -2,3 +2,3 @@\n   let sum = 0;\n-  for (const item of items) sum += item.price;\n+  for (const item of items) sum += item.price * item.qty;\n   return sum;",
        },
      ],
      status: "completed",
    });
    await wait(400);
    await this.say(turnId, "Running the tests again.", false);
    if (!(await this.approveCommand(turnId, "node --test")))
      return this.finish("completed", turnId);
    await this.run(turnId, "node --test", PASSING);
    await this.say(
      turnId,
      "Fixed `total()` in `cart.js`: it now adds `price * qty` for each item. All 3 tests pass.",
    );
  }

  /** Scribe reads the project in a workspace chat, asks how long, then has the README written. */
  private async scribeWrites(turnId: string) {
    const chat = await this.startChat("Write README", ASK.outline);
    await this.until(chat);
    await gate("scribe-ask").open;
    const answer = await this.onRequest(
      "item/tool/requestUserInput",
      {
        threadId: this.threadId,
        turnId,
        itemId: `question-${turnId}`,
        questions: [
          {
            id: "length",
            header: "README",
            question: "Should the README be short or detailed?",
            options: [
              { label: "Short", description: "What it does, one example, how to run the tests" },
              { label: "Detailed", description: "Adds the API of total() and more examples" },
            ],
          },
        ],
      },
      `question-${turnId}`,
    );
    const detailed = JSON.stringify(answer).includes("Detailed");
    await this.control({
      kind: "send",
      sessionId: chat,
      text: detailed ? ASK.detailed : ASK.short,
    });
    await wait(800);
    await this.until(chat);
    await this.say(
      turnId,
      `README.md is written, ${detailed ? "detailed" : "short"} as you asked: what the project does, a usage example for \`total()\`, and how to run the tests.`,
    );
  }

  private async outlineChat(turnId: string) {
    await wait(500);
    this.read(turnId, "cart.js", CART);
    await wait(400);
    this.read(turnId, "cart.test.js", CART_TEST);
    await wait(400);
    await this.say(
      turnId,
      "The project is one module, `cart.js`, exporting `total(items)`, with three tests in `cart.test.js` run by `node --test`. A README should say what `total()` does, show one call, and say how to run the tests.",
    );
  }

  private async readmeChat(turnId: string) {
    await wait(600);
    const file = { file_path: join(this.cwd, "README.md"), content: README };
    if (!(await this.approveFile(turnId, "Write", file))) return this.finish("completed", turnId);
    writeFileSync(file.file_path, README);
    await wait(500);
    await this.say(
      turnId,
      "Wrote `README.md`: a one-line summary, a usage example for `total()`, and how to run the tests with `node --test`.",
    );
  }

  /** Checker reads Builder's chat, then (when the recording says) gives its short review. */
  private async checkerReviews(turnId: string) {
    const { sessions } = (await this.control({ kind: "sessions" })) as {
      sessions: { id: string; name: string }[];
    };
    const fix = sessions.find((session) => session.name === "Fix cart total");
    if (fix) {
      this.item({
        id: `read-chat-${turnId}`,
        type: "mcpToolCall",
        status: "completed",
        tool: "mcp__concors-supervisor__concors_control",
        arguments: { operation: { kind: "read", sessionId: fix.id } },
        result: "ok",
      });
    }
    await gate("checker-review").open;
    await this.say(
      turnId,
      "Looks good. `total()` now multiplies price by qty, and the test that expected 10 passes. One note for later: an item without `qty` would make the total NaN, so defaulting it to 1 would be safer.",
    );
  }

  /** Checker asks to run the Node version check from its own conversation, then reports. */
  private async checkerNode(turnId: string) {
    await wait(400);
    if (!(await this.approveCommand(turnId, "node --version")))
      return this.finish("completed", turnId);
    await this.run(turnId, "node --version", "v24.4.0");
    await this.say(
      turnId,
      "This machine runs Node 24.4.0, and `node --test` is built in, so the tests run as they are.",
    );
  }

  /** A reply written slowly enough that streaming shows in the walkthrough video. */
  private async answer(turnId: string, text: string) {
    await wait(900);
    await this.say(turnId, text, true, 24, 110);
  }

  override async request(method: string, params: unknown = {}): Promise<unknown> {
    if (method === "model/list")
      return {
        data: [
          {
            model: MODEL.id,
            displayName: MODEL.name,
            serviceTiers: [],
            supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "high" }],
            defaultReasoningEffort: "high",
          },
        ],
      };
    if (method === "thread/start" || method === "thread/resume") {
      const started = (await super.request(method, params)) as Record<string, unknown>;
      return { ...started, model: MODEL.id };
    }
    if (method !== "turn/start") return super.request(method, params);
    this.turnId = `turn-${++TestAgentProvider.turns}`;
    const turnId = this.turnId;
    this.emit("turn/started", { turn: { id: turnId, status: "inProgress", items: [] } });
    const raw = ((params as { input: { text: string }[] }).input[0]?.text ?? "").replace(
      /^<concors-tools>[\s\S]*?<\/concors-tools>\n\n/,
      "",
    );
    const at = raw.lastIndexOf(REFERENCES);
    const text = (at < 0 ? raw : raw.slice(0, at)).trim();
    const flow = (): Promise<unknown> => {
      if (text.includes("Split it across the team")) return this.supervisorSplits(turnId);
      if (text === ASK.builder) return this.builderFixes(turnId);
      if (text === ASK.scribe) return this.scribeWrites(turnId);
      if (text === ASK.review) return this.checkerReviews(turnId);
      if (text === ASK.node) return this.checkerNode(turnId);
      if (text === ASK.fix) return this.fixChat(turnId);
      if (text === ASK.outline) return this.outlineChat(turnId);
      if (text === ASK.short || text === ASK.detailed) return this.readmeChat(turnId);
      if (/what is everyone doing/i.test(text))
        return this.answer(
          turnId,
          "Here's the team:\n\n- **Builder** is fixing the total bug in `cart.js` and waits for you to allow a test run.\n- **Checker** wants to run `node --version` to check the tests run on this machine.\n- **Scribe** is waiting on you: should the README be short or detailed?",
        );
      if (/how should I reply/i.test(text))
        return this.answer(
          turnId,
          "Scribe asks whether the README should be short or detailed. I'd answer **Short**: the project is one file and three tests, so a summary, one example and how to run the tests cover it.",
        );
      if (/summari[sz]e what the team did/i.test(text))
        return this.answer(
          turnId,
          "- **Builder** fixed the cart total bug: `total()` now multiplies price by qty, and all 3 tests pass.\n- **Checker** reviewed the fix and approved it, with one note: default a missing `qty` to 1.\n- **Scribe** wrote a short `README.md` with a usage example and how to run the tests.",
        );
      return this.answer(turnId, "Got it.");
    };
    void flow().catch((error: unknown) => {
      console.error("Demo turn failed:", error);
      this.finish("failed", turnId);
    });
    return { turn: { id: turnId, status: "inProgress", items: [] } };
  }
}

const allowed = (result: unknown) => {
  const text = JSON.stringify(result ?? "");
  return !/decline|cancel|deny/i.test(text);
};

/** What the review dialog says above each waiting item, as the small model would write it. */
function explain(prompt: string): string {
  // The facts the model is given, after its rules: the bot, what waits, and what was last said.
  const facts = prompt.slice(prompt.lastIndexOf("\nBot: "));
  const said = /The agent's last message: (.*)/.exec(facts)?.[1] ?? "";
  if (/Question for the person/.test(facts)) return "NONE";
  if (/README\.md/.test(facts))
    return "Scribe wants to save the short README you asked for. Once it is saved, it reports back to Supervisor.";
  if (/cart\.js/.test(facts) && /old_string/.test(facts))
    return "Builder found the total adds up prices but ignores each item's quantity, which is why the test gets 6 instead of 10. This one-line change multiplies them, then it runs the tests again.";
  if (/node --test/.test(facts))
    return /again/i.test(said)
      ? "Builder changed how the total is worked out and wants to run the tests again to check the fix."
      : "Builder wants to run the project's tests to see which one fails before changing anything.";
  if (/node --version/.test(facts))
    return "Checker wants to see which Node this machine runs, to know the tests' built-in runner is there. It only reads the version.";
  return "NONE";
}

// The server's process, when run directly by the demo config's web server.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Everything it keeps lives in a demo home, made fresh each run: its data folder (never the
  // default ~/.concors) and the sandbox, the only folder the Open folder dialog then lists.
  rmSync(DEMO_HOME, { recursive: true, force: true });
  const directory = join(DEMO_HOME, ".concors");
  mkdirSync(directory, { recursive: true });
  process.env["HOME"] = DEMO_HOME;
  process.env["CONCORS_DATA_DIR"] = directory;
  process.env["PATH"] =
    installTestCodexProfile(directory) + delimiter + (process.env["PATH"] ?? "");
  installTestClaudeProfile(directory);
  if (process.platform !== "win32") process.env["SHELL"] = "/bin/sh";
  // Claude Code only, the provider the story's model belongs to, so every chat opens in it.
  mkdirSync(join(directory, "providers"), { recursive: true });
  writeFileSync(
    join(directory, "providers", "config.json"),
    JSON.stringify({
      revision: 1,
      providers: providerPresets
        .filter((preset) => ["codex", "opencode"].includes(preset.id))
        .map((preset) => ({ ...preset, enabled: false })),
      active: {},
    }),
  );
  // The bug unfixed and no README.
  mkdirSync(SANDBOX, { recursive: true });
  writeFileSync(join(SANDBOX, "cart.js"), CART);
  writeFileSync(join(SANDBOX, "cart.test.js"), CART_TEST);
  writeFileSync(
    join(SANDBOX, "package.json"),
    '{ "name": "agent-sandbox-demo", "type": "module" }\n',
  );
  TEMPORARY_FOLDERS.roots = () => [];
  const server = createDaemonServer(
    loadDaemonConfig({ port: DEMO_DAEMON_PORT, logLevel: "warn" }, {}),
    {
      workspacePath: join(directory, "workspace.sqlite"),
      claudeHome: join(directory, "claude-home"),
      // Signed in from the start, so no chat asks to connect an account.
      accountBackendFactory: () => ({
        read: async () => ({ connected: true, methods: [] }),
        start: async () => ({}),
        complete: async () => undefined,
        close: async () => undefined,
      }),
      gitHub: fixtureGitHub,
      explainModel: async ({ prompt, signal }) => {
        await wait(900);
        if (signal.aborted) throw new Error("No explanation");
        if (process.env["DEMO_DEBUG"]) console.error("EXPLAIN\n" + prompt.split("\n\n").pop());
        return { text: explain(prompt), model: MODEL.id };
      },
      agentProviderFactory: (cwd, handler, provider, tools) => {
        const agent = new DemoAgentProvider(handler, provider, tools);
        agent.cwd = cwd;
        return agent;
      },
    },
  );
  // The demo's web origin, read as the one the daemon allows (as the acceptance daemon does).
  const uiOrigin = process.env["CONCORS_E2E_UI_ORIGIN"];
  if (uiOrigin && new URL(uiOrigin).hostname === "localhost")
    server.app.addHook("onRequest", async (request) => {
      if (request.headers.origin === uiOrigin) request.headers.origin = "http://localhost:1420";
    });
  server.app.post("/demo/release", async (request) => {
    const { name } = request.body as { name: string };
    gate(name).release();
    return { released: name };
  });
  await server.listen();
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.on(signal, () => void server.close());
}
