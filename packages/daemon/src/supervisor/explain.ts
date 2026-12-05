import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
export const EXPLANATION_LIMIT = 180;
/** About how many words the model is asked for. */
export const EXPLANATION_WORDS = 25;
/**
 * Which instructions a saved explanation was written under. One saved under older instructions is
 * written again the next time its item is shown.
 */
export const EXPLANATION_VERSION = 8;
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
  /** Which of the three it is, which decides what the person can do about it. */
  kind: ExplainKind;
  /**
   * The message that started the turn, exactly, labelled by who wrote it (see `explainTrigger`):
   * the person's own, a hand-off request, or an instruction a bot sent. Empty when there is none.
   */
  trigger: string;
  /** The agent's last message before it asked or failed. */
  said: string;
}

export type ExplainKind = "approval" | "question" | "failure";

/** Who wrote the message that started the turn. */
export type TriggerSource =
  { kind: "person" } | { kind: "handoff"; from: string } | { kind: "instruction"; from: string };

/** The trigger as the model is told it: who wrote it, then exactly what they wrote. */
export function explainTrigger(source: TriggerSource, text: string): string {
  const said = text.trim();
  if (!said) return "";
  const label =
    source.kind === "person"
      ? "The person's own message"
      : source.kind === "handoff"
        ? `The hand-off request ${source.from} sent`
        : `The instruction ${source.from} sent`;
  return `${label}, exactly as written: ${cut(said, 600)}`;
}

/** What the Needs you dialog offers for each kind of item; nothing else may be described. */
export const EXPLAIN_ACTIONS: Record<ExplainKind, string> = {
  approval: "allow or decline the request, or ask a bot about it",
  question: "answer the question, or ask a bot about it",
  failure: "try again, open its chat, or ask a bot about it",
};

/** What a question's explanation is when it would only restate the question. */
export const NO_EXPLANATION = "NONE";

/** The item a session waits on the person for (see `supervisorExplainKey`). */
export const explainKey = (agent: AgentInfo) => supervisorExplainKey(agent);

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max).trimEnd()} [cut]` : text;

/** What is waiting, as the model is told it: a request, the questions, or the error. */
export function explainKind(agent: AgentInfo): ExplainKind {
  const pending = agent.pending[0];
  return pending?.kind === "approval" ? "approval" : pending ? "question" : "failure";
}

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
    `A coding bot is waiting on a person. Write at most two sentences and about ${EXPLANATION_WORDS} words in total for that person. First sentence: what the bot wants or what went wrong. Second sentence, only if the facts below say it: what happens next.`,
    `Rules: plain text only, no markdown, no lists, no quotes around the answer. Call a bot by its name alone ("${context.bot}", never "the ${context.bot} bot" or "the bot ${context.bot}"). The person sees the request itself right below your words, so never name or restate what is waiting: not the file or its contents, not the command, not the question or its options. Never repeat instructions such as "and do nothing else" or "directly with its file tool". Name a file by its file name alone, never a folder path. Never quote an error message: say what happened in everyday words. At most ${EXPLANATION_LIMIT} characters.`,
    `Reasons: state why only if the trigger or the agent's last message below says why; otherwise leave the reason out. Never guess, infer or invent a reason, and never say the trigger asked for something it does not say. The same goes for purposes and next steps: never say what the bot will do with an answer, a file or a result unless the facts say so. Describe things in the facts' own terms: never call something a test, a draft or an example unless the facts do. Say only what the facts below support.`,
    `Actions: in the dialog, the person can only ${EXPLAIN_ACTIONS[context.kind]}. Never describe, suggest or promise any other action, such as undoing it or doing it by hand.`,
    ...(context.kind === "failure"
      ? [
          `For a failure, the first sentence says what ${context.bot} was doing when it stopped, in the trigger's own terms and naming the file or task it was on, such as "${context.bot} stopped while creating REPORT.md." Never a generic "its turn failed" or "its last attempt stopped". The request box shows only the error, so naming the task from the trigger is not a repeat.`,
        ]
      : []),
    ...(context.kind === "approval"
      ? [
          `For an approval, never end with a question such as "Allow the file changes?": the buttons below already ask it. Never quote or restate the content shown in the request box, such as the text a file will hold or the command itself.`,
        ]
      : []),
    ...(context.kind === "question"
      ? [
          `The question is already the dialog's title. Never repeat or paraphrase what it asks. If you have nothing to add beyond the question itself, such as a reason given below or what happens once it is answered, answer exactly ${NO_EXPLANATION} (still followed by the two lines below).`,
        ]
      : []),
    ...(context.kind === "failure" ? [] : [pickRules(context.kind)]),
    "",
    `Bot: ${context.bot}`,
    ...(context.place ? [`Where: ${context.place}`] : []),
    `Waiting: ${context.waiting}`,
    `Trigger: ${context.trigger || "none given"}`,
    ...(context.said ? [`The agent's last message: ${cut(context.said, 600)}`] : []),
  ].join("\n");
}

/** The two lines an approval's or a question's answer ends with: the pick, and safe or risky. */
export function pickRules(kind: Exclude<ExplainKind, "failure">): string {
  return [
    "After your sentences, add exactly two lines, and nothing after them:",
    kind === "approval"
      ? "PICK: allow or decline, whichever you would choose"
      : "PICK: the exact label of the choice you would pick",
    "RISK: safe or risky, then a dash and why in under 15 words",
    "Risky means it deletes files or folders, reaches anything outside the chat's workspace, goes online, downloads or installs anything, merges, pushes, force-pushes or resets in git or deletes a branch, changes credentials, settings or permissions, or you are not sure. Safe means running tests, linters, type-checks or builds in the workspace, reading files, editing files in the workspace, or answering with one of the choices offered. When in doubt, risky.",
  ].join("\n");
}

/** An answer's sentences, with its PICK and RISK lines taken off and read. */
export function pickLines(raw: string): {
  text: string;
  pick?: string;
  risk?: "safe" | "risky";
  why?: string;
} {
  const pickLine = /^\s*\**PICK\**\s*:\s*(.+?)\s*$/im.exec(raw);
  const riskLine = /^\s*\**RISK\**\s*:\s*(safe|risky)\b\s*[-–—:,.]?\s*(.*?)\s*$/im.exec(raw);
  const text = raw
    .split("\n")
    .filter((line) => !/^\s*\**(?:PICK|RISK)\**\s*:/i.test(line))
    .join("\n")
    .trim();
  const said = pickLine?.[1]?.replace(/^["'“`]+|["'”`.]+$/g, "").trim();
  const pick = !said
    ? undefined
    : /^allow\b/i.test(said)
      ? "allow"
      : /^(?:decline|deny|reject)\b/i.test(said)
        ? "decline"
        : said.slice(0, 200);
  const reason = riskLine?.[2]
    ?.replace(/^["'“]+|["'”]+$/g, "")
    .replace(/[*_`]+/g, "")
    .trim();
  const why = reason
    ? `${reason.charAt(0).toUpperCase()}${reason.slice(1)}`
        .replace(/([^.!?])$/, "$1.")
        .slice(0, 200)
    : undefined;
  return {
    text,
    ...(pick ? { pick } : {}),
    ...(riskLine?.[1] ? { risk: riskLine[1].toLowerCase() as "safe" | "risky" } : {}),
    ...(why ? { why } : {}),
  };
}

/**
 * What an answer repeats from what the person already sees below it, or gets wrong for its kind:
 * the request's file names, most of the question's own words, the instruction's "nothing else" and
 * "directly"; for an approval, quoted content or a closing question the buttons already ask; for a
 * failure, no word of what the bot was doing (the trigger's file names).
 */
export function repeated(
  answer: string,
  context: Pick<ExplainContext, "waiting"> & Partial<Pick<ExplainContext, "kind" | "trigger">>,
): string[] {
  const text = answer.toLowerCase();
  const files = (from: string) => [
    ...new Set(from.match(/[\w@+-][\w.@+-]*\.[A-Za-z][A-Za-z\d]{0,9}\b/g) ?? []),
  ];
  const found = files(context.waiting).filter((file) => text.includes(file.toLowerCase()));
  const question = /^Question for the person: ([\s\S]*?)(?: \(options:|$)/.exec(
    context.waiting,
  )?.[1];
  if (question) {
    const words = [...new Set(question.toLowerCase().match(/[a-z']{5,}/g) ?? [])];
    if (words.length >= 3 && words.filter((w) => text.includes(w)).length * 2 >= words.length)
      found.push("the question");
  }
  for (const phrase of ["nothing else", "directly"])
    if (text.includes(phrase)) found.push(`"${phrase}"`);
  if (context.kind === "approval") {
    if (/["“'‘][^"”'’]{2,}["”'’]/.test(answer)) found.push("quoted content from the request");
    if (/\?\s*$/.test(answer)) found.push("a closing question the buttons already ask");
  }
  if (context.kind === "failure") {
    const doing = files(context.trigger ?? "");
    if (doing.length && !doing.some((file) => text.includes(file.toLowerCase())))
      found.push(`nothing of what it was doing (say it stopped while working on ${doing[0]})`);
  }
  return found;
}

/** An approval's closing question, which its buttons already ask, left out. */
export function withoutClosingQuestion(text: string): string {
  const sentences = sentencesOf(text);
  while (sentences.length > 1 && /\?\s*$/.test(sentences.at(-1) ?? "")) sentences.pop();
  return sentences.join(" ");
}

/** Asked once more when the first answer runs over the limit or repeats what the request shows. */
export function shorterPrompt(prompt: string, answer: string, repeats: string[] = []): string {
  return [
    prompt,
    "",
    `Your answer was ${answer.length} characters: "${answer}"`,
    ...(repeats.length
      ? [
          `It has ${repeats.join(", ")}. Leave out what the person already sees below it, and keep to the rules for this kind of item.`,
        ]
      : []),
    `Write it again in at most ${EXPLANATION_LIMIT} characters and two sentences, about ${EXPLANATION_WORDS} words.`,
  ].join("\n");
}

/** "the Checker bot" and "the bot Checker" are "Checker"; the original Supervisor is "Supervisor". */
const byName = (text: string) =>
  text
    .replace(/\b[Tt]he ([A-Z][\w-]*) bot\b/g, "$1")
    .replace(/\b[Tt]he bot ([A-Z][\w-]*)/g, "$1")
    .replace(/\b[Tt]he Supervisor\b/g, "Supervisor");

/** A stop ends a sentence only before a space ("haiku.txt" is one word), a closing quote or bracket after it included. */
const sentencesOf = (text: string) => text.split(/(?<=[.!?]|[.!?]["'”’)\]])\s+/).filter(Boolean);

/** The model's answer in one plain paragraph, before any cut: no markdown, paths cut to file names, bots by name. */
export function plainExplanation(raw: string): string {
  return byName(
    raw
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
      ),
  );
}

/** Past this many words an answer is no longer "about" the asked-for count, and is asked for again. */
export const EXPLANATION_MAX_WORDS = EXPLANATION_WORDS + 5;

/** Whether an answer fits as it is: two sentences, the character limit and about 25 words at most. */
export const fitsExplanation = (text: string) =>
  text.length <= EXPLANATION_LIMIT &&
  sentencesOf(text).length <= 2 &&
  text.split(/\s+/).filter(Boolean).length <= EXPLANATION_MAX_WORDS;

/**
 * The answer as the review shows it: two sentences and 180 characters at most, cut at the last
 * whole sentence that fits ('"round seven." The bot…' is two sentences). Only a first sentence too
 * long by itself is cut at a word.
 */
export function cleanExplanation(raw: string): string {
  const sentences = sentencesOf(plainExplanation(raw)).slice(0, 2);
  let text = "";
  for (const sentence of sentences) {
    const next = text ? `${text} ${sentence}` : sentence;
    if (next.length > EXPLANATION_LIMIT) break;
    text = next;
  }
  // Still well past about 25 words after its one retry: the first sentence says what and why.
  const count = (part: string) => part.split(/\s+/).filter(Boolean).length;
  const first = sentences[0] ?? "";
  if (
    text !== first &&
    count(text) > EXPLANATION_MAX_WORDS &&
    count(first) <= EXPLANATION_MAX_WORDS
  )
    return first;
  if (text) return text;
  const words = (sentences[0] ?? "").slice(0, EXPLANATION_LIMIT - 1).replace(/\s+\S*$/, "");
  return words ? `${words.replace(/[\s,;:]+$/, "")}…` : "";
}

/**
 * An empty folder of the explanation's own, made and removed synchronously: Node's file thread
 * pool can be full of reads waiting on a macOS privacy prompt (a workspace under Documents before
 * the person answers it), and an explanation must not wait behind them.
 */
const tempFolder = () => mkdtempSync(join(tmpdir(), "concors-explain-"));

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
  const folder = tempFolder();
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
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Codex's small model, one turn, read-only, in an empty folder of its own. */
async function codexExplain(model: string, prompt: string, signal: AbortSignal) {
  const folder = tempFolder();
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
    const text = readFileSync(out, "utf8");
    if (!text.trim()) throw new Error("Empty explanation");
    return { text, model };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** An explanation as `read` gives it: none to show when failed, with the model's pick when it gave one. */
export interface ExplanationRead {
  status: "ready" | "failed" | "skipped";
  text?: string;
  pick?: string;
  risk?: "safe" | "risky";
  why?: string;
}

/** An explanation as the daemon keeps it, under `explanation:<key>`. */
export interface ExplanationRecord {
  /** "skipped": a question's, which would only have restated the question. */
  status: "pending" | "ready" | "failed" | "skipped";
  text?: string;
  provider: string;
  model?: string;
  costUsd?: number;
  /** How long the call took, in milliseconds. */
  ms?: number;
  /** Why there is none: the error, "timeout", or "restarted". */
  reason?: string;
  /** Which instructions it was written under (see `EXPLANATION_VERSION`); none before the second. */
  version?: number;
  /** Whether the first answer ran over the limit and the model was asked once more. */
  retried?: boolean;
  /** The small model's pick and its safe or risky judgement (see `pickLines`), from version 8. */
  pick?: string;
  risk?: "safe" | "risky";
  why?: string;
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

  /** Whether this item was ever asked for under the current instructions. */
  known(key: string): boolean {
    if (this.running.has(key)) return true;
    const record = this.record(key);
    return !!record && record.version === EXPLANATION_VERSION;
  }

  record(key: string): ExplanationRecord | undefined {
    return this.store.supervisorRecord(PREFIX + key) as ExplanationRecord | undefined;
  }

  /** Asks for an item's explanation, unless it ever was. */
  start(key: string, provider: AgentProviderId, context: () => ExplainContext): void {
    if (this.known(key)) return;
    const at = new Date().toISOString();
    const save = (record: Omit<ExplanationRecord, "provider" | "at">) =>
      this.store.saveSupervisorRecord(PREFIX + key, {
        provider,
        at,
        version: EXPLANATION_VERSION,
        ...record,
      });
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
        const facts = context();
        const prompt = explainPrompt(facts);
        const ask = (text: string) => {
          const call = model({ provider, prompt: text, signal: controller.signal });
          // Past the timeout, a late failure has nothing left to tell.
          call.catch(() => undefined);
          return Promise.race([call, timeout]);
        };
        let out = await ask(prompt);
        let costUsd = out.costUsd;
        // The pick and the judgement ride on the answer's last two lines; a retry may restate them.
        let judged = pickLines(out.text);
        const judgement = () => ({
          ...(judged.pick ? { pick: judged.pick } : {}),
          ...(judged.risk ? { risk: judged.risk } : {}),
          ...(judged.why ? { why: judged.why } : {}),
        });
        const first = plainExplanation(judged.text);
        // A question's that would only restate it is none: the question is the dialog's title.
        const restates = (text: string) =>
          facts.kind === "question" &&
          (new RegExp(`^${NO_EXPLANATION}\\.?$`, "i").test(text.trim()) ||
            repeated(text, facts).includes("the question"));
        const skip = (retried: boolean) =>
          save({
            status: "skipped",
            ...judgement(),
            model: out.model,
            ...(costUsd === undefined ? {} : { costUsd }),
            ms: Date.now() - started,
            ...(retried ? { retried } : {}),
          });
        if (first && restates(first)) return skip(false);
        // Over the limit, or naming what the request shows: asked once more with the limit
        // restated and what to leave out, then cut at a whole sentence.
        const repeats = first ? repeated(first, facts) : [];
        const retried = !!first && (!fitsExplanation(first) || repeats.length > 0);
        if (retried) {
          out = await ask(shorterPrompt(prompt, first, repeats));
          if (out.costUsd !== undefined) costUsd = (costUsd ?? 0) + out.costUsd;
          const again = pickLines(out.text);
          judged = { ...judged, ...again };
          if (restates(plainExplanation(again.text))) return skip(true);
        }
        const cleaned = cleanExplanation(judged.text);
        const text = facts.kind === "approval" ? withoutClosingQuestion(cleaned) : cleaned;
        if (!text) throw new Error("Empty explanation");
        save({
          status: "ready",
          text,
          ...judgement(),
          model: out.model,
          ...(costUsd === undefined ? {} : { costUsd }),
          ms: Date.now() - started,
          ...(retried ? { retried } : {}),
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

  /**
   * One answer to a prompt from the same small model, within the same timeout: the Supervisor's
   * suggestions (see `suggest.ts`) and chats' short titles. Rejects without a model, past the
   * timeout, or when it fails.
   */
  async ask(provider: AgentProviderId, prompt: string): Promise<string> {
    if (!this.model) throw new Error("no model");
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.model({ provider, prompt, signal: controller.signal }).then((out) => out.text),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error("timeout"));
          }, this.timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * The item's explanation once it is written, skipped or has failed; failed when never asked
   * for.
   */
  async read(key: string): Promise<ExplanationRead> {
    await this.running.get(key);
    const record = this.record(key);
    const judged = {
      ...(record?.pick ? { pick: record.pick } : {}),
      ...(record?.risk ? { risk: record.risk } : {}),
      ...(record?.why ? { why: record.why } : {}),
    };
    if (record?.status === "skipped") return { status: "skipped", ...judged };
    return record?.status === "ready" && record.text
      ? { status: "ready", text: record.text, ...judged }
      : { status: "failed" };
  }
}
