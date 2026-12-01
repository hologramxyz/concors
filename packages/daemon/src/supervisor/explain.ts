import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { supervisorExplainKey, type AgentInfo, type AgentProviderId } from "@concors/protocol";
import { launch } from "../agents/providers/launch.ts";
import { resolveProfile } from "../terminal/profiles.ts";

/*
 * A written explanation for each item that waits on the person in the bots' work: an approval, a
 * question or a failed turn. A small, cheap model of the chat's own provider writes one or two
 * plain sentences from what is waiting, what led to it and what the agent last said, once per
 * item, in a conversation of its own: never the agent's, whose context it leaves untouched.
 */

/** Longest an explanation may be, in characters. */
export const EXPLANATION_LIMIT = 280;
/** How long one may take before the review shows what it shows without one. */
export const EXPLAIN_TIMEOUT_MS = 20_000;

/** Which model writes explanations for each provider; others get none. */
export const EXPLAIN_MODELS: Partial<Record<AgentProviderId, string>> = {
  claude: "haiku",
  codex: "gpt-6-luna",
};

export interface ExplainInput {
  provider: AgentProviderId;
  prompt: string;
  signal: AbortSignal;
}
export interface ExplainOutput {
  text: string;
  /** The model that wrote it, as the provider named it. */
  model: string;
  /** What the call cost, when the provider says. */
  costUsd?: number | undefined;
}
/** Writes one explanation; rejects when it cannot. */
export type ExplainModel = (input: ExplainInput) => Promise<ExplainOutput>;

/** What led to an item, gathered from the daemon's own records. */
export interface ExplainContext {
  /** The bot whose work it is, and where: "Builder", "a chat named Notes in agent-sandbox-bots". */
  bot: string;
  place: string;
  /** What waits: the request, the questions, or the error. */
  waiting: string;
  /** The instruction or hand-off that led to it. */
  cause: string;
  /** The agent's last message before it asked or failed. */
  said: string;
}

/** The item a session waits on the person for (see `supervisorExplainKey`). */
export const explainKey = (agent: AgentInfo) => supervisorExplainKey(agent);

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max).trimEnd()} [cut]` : text;

/** What is waiting, as the model is told it: a request, the questions, or the error. */
export function waitingText(agent: AgentInfo): string {
  const pending = agent.pending[0];
  if (pending?.kind === "approval")
    return cut(
      [`Approval requested: ${pending.title}`, pending.summary].filter(Boolean).join("\n"),
      700,
    );
  if (pending?.kind === "questions")
    return cut(
      `Question for the person: ${pending.questions
        .map((q) =>
          [
            q.question,
            q.options?.length ? `(options: ${q.options.map((o) => o.label).join(", ")})` : "",
          ]
            .filter(Boolean)
            .join(" "),
        )
        .join(" ")}`,
      600,
    );
  return cut(`The turn failed with this error: ${agent.error ?? "unknown error"}`, 600);
}

/** The model's whole prompt: its task, then only what it is given. */
export function explainPrompt(context: ExplainContext): string {
  return [
    "A coding bot is waiting on a person. Write one or two plain sentences for that person: what the bot wants or what went wrong, why (the instruction or hand-off that led to it), and what happens next if the person agrees.",
    `Rules: plain text only, no markdown, no lists, no quotes around the answer. Name a file by its file name alone, never a folder path. Never quote an error message, a command or a file's contents word for word: say what happened in everyday words. At most ${EXPLANATION_LIMIT} characters. Say only what the facts below support.`,
    "",
    `Bot: ${context.bot}`,
    ...(context.place ? [`Where: ${context.place}`] : []),
    `Waiting: ${context.waiting}`,
    ...(context.cause ? [`What led to it: ${cut(context.cause, 600)}`] : []),
    ...(context.said ? [`The agent's last message: ${cut(context.said, 600)}`] : []),
  ].join("\n");
}

/**
 * The model's answer as the review shows it: one paragraph without markdown, paths cut to their
 * file names, two sentences and 280 characters at most, ending on a whole word.
 */
export function cleanExplanation(raw: string): string {
  let text = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“]|["'”]$/g, "")
    // A path keeps only its last part, the file's name.
    .replace(
      /(?:~|\.{1,2})?(?:\/[^\s/,;:()"'`]+){2,}\/?|(?:[^\s/,;:()"'`]+\/){2,}[^\s/,;:()"'`]+/g,
      (path) => {
        const parts = path.split("/").filter(Boolean);
        return parts.at(-1) ?? path;
      },
    );
  // A stop ends a sentence only before a space ("haiku.txt" is one word), a closing quote or
  // bracket after it included: '"round seven." The bot…' is two sentences.
  const sentences = text.split(/(?<=[.!?]|[.!?]["'”’)\]])\s+/);
  text = sentences.slice(0, 2).join(" ").trim();
  if (text.length <= EXPLANATION_LIMIT) return text;
  const first = sentences[0]?.trim() ?? "";
  if (first && first.length <= EXPLANATION_LIMIT) return first;
  const words = text.slice(0, EXPLANATION_LIMIT - 1).replace(/\s+\S*$/, "");
  return `${words.replace(/[\s,;:]+$/, "")}…`;
}

/** The provider's own small model, run apart from every conversation. */
export const providerExplainer: ExplainModel = async ({ provider, prompt, signal }) => {
  // To check the review without explanations, as when the model is unreachable.
  if (process.env["CONCORS_EXPLAIN_FAIL"] === "1") throw new Error("Explanations are turned off");
  const model = EXPLAIN_MODELS[provider];
  if (!model) throw new Error(`No explanation model for ${provider}`);
  if (provider === "claude") return claudeExplain(model, prompt, signal);
  return codexExplain(model, prompt, signal);
};

/**
 * Claude Code's smallest model with no tools, no settings, hooks or instructions from the machine,
 * and no saved session, in an empty folder of its own (never a workspace, so no folder prompts).
 */
async function claudeExplain(model: string, prompt: string, signal: AbortSignal) {
  const folder = await mkdtemp(join(tmpdir(), "concors-explain-"));
  const abortController = new AbortController();
  const abort = () => abortController.abort();
  signal.addEventListener("abort", abort, { once: true });
  try {
    let text = "";
    let costUsd: number | undefined;
    let used = model;
    for await (const message of query({
      prompt,
      options: {
        model,
        cwd: folder,
        tools: [],
        maxTurns: 1,
        settingSources: [],
        persistSession: false,
        systemPrompt: "You explain, in plain words, what a coding bot is waiting for.",
        pathToClaudeCodeExecutable: resolveProfile("claude").command,
        abortController,
      },
    })) {
      if (message.type === "system" && message.subtype === "init") used = message.model;
      if (message.type === "result") {
        costUsd = message.total_cost_usd;
        if (message.subtype !== "success")
          throw new Error(`Explanation failed: ${message.subtype}`);
        text = message.result;
      }
    }
    if (!text.trim()) throw new Error("Empty explanation");
    return { text, model: used, costUsd };
  } finally {
    signal.removeEventListener("abort", abort);
    await rm(folder, { recursive: true, force: true });
  }
}

/** Codex's small model, one turn, read-only, in an empty folder of its own. */
async function codexExplain(model: string, prompt: string, signal: AbortSignal) {
  const folder = await mkdtemp(join(tmpdir(), "concors-explain-"));
  const out = join(folder, "answer.txt");
  try {
    const child = launch(
      "codex",
      [
        "exec",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "-m",
        model,
        "-c",
        'model_reasoning_effort="low"',
        "--output-last-message",
        out,
        "-",
      ],
      folder,
    );
    const stop = () => child.kill();
    signal.addEventListener("abort", stop, { once: true });
    child.stdout.resume();
    child.stderr.resume();
    child.stdin.end(prompt);
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    signal.removeEventListener("abort", stop);
    if (code !== 0) throw new Error(`Codex exited with code ${code}`);
    const text = await readFile(out, "utf8");
    if (!text.trim()) throw new Error("Empty explanation");
    return { text, model };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** An explanation as the daemon keeps it, under `explanation:<key>`. */
export interface ExplanationRecord {
  status: "pending" | "ready" | "failed";
  text?: string;
  provider: string;
  model?: string;
  costUsd?: number;
  /** How long the call took, in milliseconds. */
  ms?: number;
  /** Why there is none: the error, "timeout", or "restarted". */
  reason?: string;
  at: string;
}

interface RecordStore {
  supervisorRecord(key: string): unknown;
  saveSupervisorRecord(key: string, value: unknown): void;
  supervisorRecordEntries(prefix: string): { key: string; value: unknown }[];
  deleteSupervisorRecords(keys: readonly string[]): void;
}

const PREFIX = "explanation:";
/** How many explanations are kept; the oldest go first. */
const KEPT = 500;

/**
 * Each waiting item's explanation, asked for once: saved with the item's key as it arrives or
 * fails, and every later read reuses it. A call never retries, and one that takes longer than the
 * timeout counts as failed.
 */
export class Explanations {
  private readonly running = new Map<string, Promise<void>>();
  private readonly store: RecordStore;
  private readonly model: ExplainModel | null;
  private readonly timeoutMs: number;
  constructor(store: RecordStore, model: ExplainModel | null, timeoutMs = EXPLAIN_TIMEOUT_MS) {
    this.store = store;
    this.model = model;
    this.timeoutMs = timeoutMs;
    // One still being written when the daemon stopped is not asked for again.
    const entries = store.supervisorRecordEntries(PREFIX);
    for (const { key, value } of entries)
      if ((value as ExplanationRecord).status === "pending")
        store.saveSupervisorRecord(key, {
          ...(value as ExplanationRecord),
          status: "failed",
          reason: "restarted",
        });
    const old = entries
      .sort((a, b) =>
        String((b.value as ExplanationRecord).at).localeCompare(
          String((a.value as ExplanationRecord).at),
        ),
      )
      .slice(KEPT);
    if (old.length) store.deleteSupervisorRecords(old.map((entry) => entry.key));
  }

  /** Whether this item was ever asked for. */
  known(key: string): boolean {
    return this.running.has(key) || !!this.store.supervisorRecord(PREFIX + key);
  }

  record(key: string): ExplanationRecord | undefined {
    return this.store.supervisorRecord(PREFIX + key) as ExplanationRecord | undefined;
  }

  /** Asks for an item's explanation, unless it ever was. */
  start(key: string, provider: AgentProviderId, context: () => ExplainContext): void {
    if (this.known(key)) return;
    const at = new Date().toISOString();
    const save = (record: Omit<ExplanationRecord, "provider" | "at">) =>
      this.store.saveSupervisorRecord(PREFIX + key, { provider, at, ...record });
    if (!this.model) return save({ status: "failed", reason: "no model" });
    save({ status: "pending" });
    const controller = new AbortController();
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error("timeout"));
      }, this.timeoutMs);
    });
    const model = this.model;
    const run = (async () => {
      try {
        const prompt = explainPrompt(context());
        const call = model({ provider, prompt, signal: controller.signal });
        // Past the timeout, a late failure has nothing left to tell.
        call.catch(() => undefined);
        const out = await Promise.race([call, timeout]);
        const text = cleanExplanation(out.text);
        if (!text) throw new Error("Empty explanation");
        save({
          status: "ready",
          text,
          model: out.model,
          ...(out.costUsd === undefined ? {} : { costUsd: out.costUsd }),
          ms: Date.now() - started,
        });
      } catch (error) {
        save({
          status: "failed",
          reason: error instanceof Error ? error.message.slice(0, 300) : "failed",
          ms: Date.now() - started,
        });
      } finally {
        clearTimeout(timer);
        this.running.delete(key);
      }
    })();
    this.running.set(key, run);
  }

  /** The item's explanation once it is written or has failed; failed when never asked for. */
  async read(key: string): Promise<{ status: "ready" | "failed"; text?: string }> {
    await this.running.get(key);
    const record = this.record(key);
    return record?.status === "ready" && record.text
      ? { status: "ready", text: record.text }
      : { status: "failed" };
  }
}
