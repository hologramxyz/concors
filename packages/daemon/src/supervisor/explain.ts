import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { AgentInfo } from "@concors/protocol";
import { launch } from "../agents/providers/launch.ts";
import { resolveProfile } from "../terminal/profiles.ts";

/*
 * A written explanation for each item a chat waits on the person for, as the Supervisor's Needs
 * you lists it: an approval, a question, a failed turn or a paused queue. A small, cheap model of
 * the chat's own provider writes one or two plain sentences from what is waiting, the message
 * that led to it and what the chat last said, once per item, in a conversation of its own: never
 * the chat's, whose context it leaves untouched. It deliberately says nothing the facts do not:
 * no guessed reasons, no next steps, nothing the review card already shows below it.
 */

/** Longest an explanation may be, in characters. */
export const EXPLANATION_LIMIT = 180;
/** About how many words the model is asked for. */
export const EXPLANATION_WORDS = 25;
/** Past this many words an answer is no longer "about" the asked-for count, and is asked again. */
export const EXPLANATION_MAX_WORDS = EXPLANATION_WORDS + 5;
/**
 * Which instructions a saved explanation was written under. One saved under other instructions is
 * written again the next time its item is asked for. Above both 2 (main's, without a pick) and 8
 * (the Overview prototype's), so neither is reused. 11: a question before any work says so plainly.
 */
export const EXPLANATION_VERSION = 11;
/** How long Supervisor's suggested answer to a question with no choices may be. */
export const ANSWER_LIMIT = 300;
/** How long one may take before the card shows what it shows without one. */
export const EXPLAIN_TIMEOUT_MS = 20_000;

/** Which model writes explanations for each provider's chats; others get none. */
export const EXPLAIN_MODELS: Readonly<Record<string, string>> = {
  claude: "haiku",
  codex: "gpt-6-luna",
};

export interface ExplainInput {
  /** The chat's engine: "claude" or "codex". */
  provider: string;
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

export type ExplainKind = "approval" | "question" | "failure" | "paused";

/** What led to an item, gathered from the daemon's own records. */
export interface ExplainContext {
  /**
   * The chat's name, as its tab or pane shows it; empty when it only has an automatic one (its
   * first message), which the explanation calls "This chat".
   */
  chat: string;
  /**
   * The names of the chat's provider ("Claude Code", "Codex"), which an unnamed chat is never
   * called by.
   */
  providers?: readonly string[] | undefined;
  /** Its workspace's name; empty when unknown. */
  workspace: string;
  /** What waits: the request, the questions, the error, or the queue. */
  waiting: string;
  kind: ExplainKind;
  /**
   * The message that started the turn, exactly, labelled by who wrote it (see `explainTrigger`).
   * Empty when there is none.
   */
  trigger: string;
  /** The chat's last message before it asked, failed or stopped. */
  said: string;
  /**
   * Whether the turn had done any work before it waited: a tool call, a plan or words of its own.
   * Unset where it is not known, which reads as started.
   */
  started?: boolean | undefined;
}

/** A question asked before the chat did any work, in place of the model's sentence. */
export const QUESTION_BEFORE_WORK = "It has a question for you before it starts.";

/** Whether the item is a question asked before the chat did any work this turn. */
export const questionBeforeWork = (context: Pick<ExplainContext, "kind" | "started">) =>
  context.kind === "question" && context.started === false;

/** Who wrote the message that started the turn. */
export type TriggerSource = { kind: "person" } | { kind: "supervisor" };

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max).trimEnd()} [cut]` : text;

/** The trigger as the model is told it: who wrote it, then exactly what they wrote. */
export function explainTrigger(source: TriggerSource, text: string): string {
  const said = text.trim();
  if (!said) return "";
  const label =
    source.kind === "person"
      ? "The person's own message"
      : "The instruction Supervisor sent to this chat";
  return `${label}, exactly as written: ${cut(said, 600)}`;
}

/** What the Needs you card offers for each kind of item; nothing else may be described. */
export const EXPLAIN_ACTIONS: Record<ExplainKind, string> = {
  approval: "allow or decline the request, open the chat, or ask Supervisor about it",
  question: "answer the question, open the chat, or ask Supervisor about it",
  failure: "open the chat, or ask Supervisor about it",
  paused: "open the chat, or ask Supervisor about it",
};

/** What a question's explanation is when it would only restate the question. */
export const NO_EXPLANATION = "NONE";

/** Which kind of item a key names (see `supervisorExplainKey`). */
export function explainKind(agent: AgentInfo, key: string): ExplainKind {
  if (key.startsWith(`${agent.id}:failed:`)) return "failure";
  if (key.startsWith(`${agent.id}:paused:`)) return "paused";
  return agent.pending[0]?.kind === "approval" ? "approval" : "question";
}

/** What is waiting, as the model is told it: the request, the questions, the error or the queue. */
export function waitingText(agent: AgentInfo, kind: ExplainKind): string {
  const pending = agent.pending[0];
  if (kind === "approval" && pending)
    return cut(
      [`Approval requested: ${pending.title}`, pending.summary].filter(Boolean).join("\n"),
      700,
    );
  if (kind === "question" && pending)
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
  if (kind === "failure")
    return cut(`The turn failed with this error: ${agent.error ?? "unknown error"}`, 600);
  const queue = agent.queue ?? [];
  // How the last turn ended is a fact the daemon records; who paused the queue is not.
  const ended =
    agent.status === "interrupted"
      ? " Its last turn was interrupted."
      : agent.status === "failed"
        ? " Its last turn failed."
        : "";
  const messages = queue
    .map((item) => item.text.trim() || item.attachments.map((file) => file.name).join(", "))
    .filter(Boolean)
    .map((text) => `- ${cut(text, 200)}`)
    .join("\n");
  return cut(
    `Its queue is paused, with ${queue.length} queued message${queue.length === 1 ? "" : "s"} not sent yet.${ended}${messages ? `\nQueued:\n${messages}` : ""}`,
    700,
  );
}

/** The model's whole prompt: its task, then only what it is given. */
export function explainPrompt(context: ExplainContext): string {
  const unnamed = !context.chat.trim();
  // How a sentence starts with the chat, and how it is named inside one.
  const name = unnamed ? "This chat" : context.chat;
  const within = unnamed ? "this chat" : context.chat;
  const providers = context.providers?.length ? ` such as ${context.providers.join(" or ")}` : "";
  return [
    `${unnamed ? "A coding chat with no name of its own" : `A coding chat named "${name}"`} is waiting on a person. Write at most two sentences and about ${EXPLANATION_WORDS} words in total for that person. First sentence: what ${within} wants or what went wrong. Second sentence, only if the facts below say it: why.`,
    `Rules: plain text only, no markdown, no lists, no quotes around the answer. ${
      unnamed
        ? `Call the chat "This chat" ("this chat" inside a sentence): never by its first message, and never by its provider's name${providers}.`
        : `Call the chat by its name alone ("${name}", never "the ${name} chat" or "the chat ${name}").`
    } Call Supervisor, the person's coordinating assistant, "Supervisor" alone, never "the Supervisor". The person sees the request itself right below your words, so never name or restate what is waiting: not the file or its contents, not the command, not the question or its options, not the queued messages. Never repeat instructions such as "and do nothing else" or "directly with its file tool". Name a file by its file name alone, never a folder path. Never quote an error message: say what happened in everyday words. At most ${EXPLANATION_LIMIT} characters.`,
    `Reasons: state why only if the trigger below says why; otherwise leave the reason out. Never guess, infer or invent a reason, and never say the trigger asked for something it does not say. Never say what happens next, or what ${within} will do with an answer, a file or a result. Describe things in the facts' own terms: never call something a test, a draft or an example unless the facts do. Say only what the facts below support.`,
    `Actions: on the card, the person can only ${EXPLAIN_ACTIONS[context.kind]}. Never describe, suggest or promise any other action, such as undoing it or doing it by hand. Never end with a question: the card's buttons already ask it.`,
    ...(context.kind === "failure"
      ? [
          `For a failure, the first sentence says what ${within} was doing when it stopped, in the trigger's own terms and naming the file or task it was on, such as "${name} stopped while creating REPORT.md." Never a generic "its turn failed" or "its last attempt stopped". The card shows only the error, so naming the task from the trigger is not a repeat.`,
        ]
      : []),
    ...(context.kind === "approval"
      ? [
          `For an approval, never quote or restate the content shown in the request box, such as the text a file will hold or the command itself.`,
        ]
      : []),
    ...(context.kind === "question"
      ? [
          `The question is already the card's title. Never repeat or paraphrase what it asks. If you have nothing to add beyond the question itself, such as a reason given in the trigger, answer exactly ${NO_EXPLANATION}.`,
        ]
      : []),
    ...(context.kind === "paused"
      ? [
          `For a paused queue, say that ${within}'s queued messages are on hold and were not sent, and how its last turn ended only if the facts say it. Never quote or restate the queued messages: the card lists them.`,
        ]
      : []),
    ...(context.kind === "approval" || context.kind === "question"
      ? [pickRules(context.kind, openQuestion(context))]
      : []),
    "",
    unnamed ? `Chat: no name of its own; call it "This chat"` : `Chat: ${name}`,
    ...(context.workspace ? [`Workspace: ${context.workspace}`] : []),
    `Waiting: ${context.waiting}`,
    `Trigger: ${context.trigger || "none given"}`,
    ...(context.said ? [`The chat's last message: ${cut(context.said, 600)}`] : []),
  ].join("\n");
}

/** Whether a question offers no choices: the person types the answer, which Supervisor suggests. */
export const openQuestion = (context: Pick<ExplainContext, "kind" | "waiting">) =>
  context.kind === "question" && !context.waiting.includes("(options:");

/**
 * The two lines an approval's or a question's answer ends with: the pick (for a question with no
 * choices, the answer Supervisor would give), and safe or risky.
 */
export function pickRules(kind: "approval" | "question", open = false): string {
  return [
    "After your sentences, add exactly two lines, and nothing after them:",
    kind === "approval"
      ? "PICK: allow or decline, whichever you would choose"
      : open
        ? `ANSWER: the answer you would give, in the person's own words and at most ${ANSWER_LIMIT} characters, or NONE if the facts don't tell you`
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
  answer?: string;
} {
  const pickLine = /^\s*\**PICK\**\s*:\s*(.+?)\s*$/im.exec(raw);
  const answerLine = /^\s*\**ANSWER\**\s*:\s*(.+?)\s*$/im.exec(raw);
  const riskLine = /^\s*\**RISK\**\s*:\s*(safe|risky)\b\s*[-–—:,.]?\s*(.*?)\s*$/im.exec(raw);
  const text = raw
    .split("\n")
    .filter((line) => !/^\s*\**(?:PICK|RISK|ANSWER)\**\s*:/i.test(line))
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
  const answer = answerLine?.[1]
    ?.replace(/^["'“`]+|["'”`]+$/g, "")
    .trim()
    .slice(0, ANSWER_LIMIT);
  return {
    text,
    ...(pick ? { pick } : {}),
    ...(riskLine?.[1] ? { risk: riskLine[1].toLowerCase() as "safe" | "risky" } : {}),
    ...(why ? { why } : {}),
    ...(answer && !/^none$/i.test(answer) ? { answer } : {}),
  };
}

/** A stop ends a sentence only before a space ("haiku.txt" is one word), a closing quote included. */
const sentencesOf = (text: string) => text.split(/(?<=[.!?]|[.!?]["'”’)\]])\s+/).filter(Boolean);

/**
 * What an answer repeats from what the person already sees below it, or gets wrong for its kind:
 * the request's file names, most of the question's own words, an instruction's "nothing else" and
 * "directly", quoted content, a closing question the buttons already ask; for a failure, no word
 * of what the chat was doing (the trigger's file names).
 */
export function repeated(
  answer: string,
  context: Pick<ExplainContext, "waiting"> &
    Partial<Pick<ExplainContext, "kind" | "trigger" | "chat" | "providers">>,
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
  if (
    (context.kind === "approval" || context.kind === "paused") &&
    /["“'‘][^"”'’]{2,}["”'’]/.test(answer)
  )
    found.push("quoted content from the request");
  if (/\?\s*$/.test(answer)) found.push("a closing question the buttons already ask");
  if (context.chat === "" && providerNamed(answer, context.providers))
    found.push('the provider\'s name where it should say "This chat"');
  if (context.kind === "failure") {
    const doing = files(context.trigger ?? "");
    if (doing.length && !doing.some((file) => text.includes(file.toLowerCase())))
      found.push(`nothing of what it was doing (say it stopped while working on ${doing[0]})`);
  }
  return found;
}

/** A closing question, which the card's buttons already ask, left out; never the only sentence. */
export function withoutClosingQuestion(text: string): string {
  const sentences = sentencesOf(text);
  while (sentences.length > 1 && /\?\s*$/.test(sentences.at(-1) ?? "")) sentences.pop();
  return sentences.join(" ");
}

/** Asked once more when the first answer breaks a rule: too long, or repeats what the card shows. */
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

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether an answer calls the chat by one of its provider's names. */
const providerNamed = (text: string, providers: readonly string[] | undefined) =>
  (providers ?? []).some((provider) => new RegExp(`\\b${escape(provider)}\\b`).test(text));

/**
 * "the Notes chat", "the chat Notes" and '"Notes"' are "Notes"; "the Supervisor" is "Supervisor".
 * A chat with no name of its own (`chat` empty, its provider's names given) is "This chat" where
 * the answer still calls it by its provider: at a sentence's start, "This chat", else "this chat".
 */
const byName = (text: string, chat: string, providers?: readonly string[]) => {
  const name = chat.trim();
  if (!name && providers?.length) {
    const any = [...providers]
      .sort((a, b) => b.length - a.length)
      .map(escape)
      .join("|");
    text = text
      .replace(new RegExp(`(^|[.!?]\\s+)(?:[Tt]he )?(?:${any})\\b`, "g"), "$1This chat")
      .replace(new RegExp(`\\b(?:the )?(?:${any})\\b`, "g"), "this chat");
  }
  const named = name
    ? text
        .replace(new RegExp(`\\b[Tt]he ["“]?${escape(name)}["”]? chat\\b`, "g"), name)
        .replace(new RegExp(`\\b[Tt]he chat ["“]?${escape(name)}["”]?`, "g"), name)
        .replace(new RegExp(`["“]${escape(name)}["”]`, "g"), name)
    : text;
  return named.replace(/\b[Tt]he Supervisor\b/g, "Supervisor");
};

/** The model's answer in one plain paragraph, before any cut: no markdown, paths cut to file names. */
export function plainExplanation(raw: string, chat = "", providers?: readonly string[]): string {
  return byName(
    raw
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`#>]+/g, "")
      .replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^["'“]|["'”]$/g, "")
      // A path keeps only its last part, the file's name.
      .replace(
        /(?:~|\.{1,2})?(?:\/[^\s/,;:()"'`]+){2,}\/?|(?:[^\s/,;:()"'`]+\/){2,}[^\s/,;:()"'`]+/g,
        (path) => path.split("/").filter(Boolean).at(-1) ?? path,
      ),
    chat,
    providers,
  );
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Whether an answer fits as it is: two sentences, the character limit and about 25 words. */
export const fitsExplanation = (text: string) =>
  text.length <= EXPLANATION_LIMIT &&
  sentencesOf(text).length <= 2 &&
  words(text) <= EXPLANATION_MAX_WORDS;

/**
 * The answer as the card shows it: two sentences and 180 characters at most, cut at the last
 * whole sentence that fits. Only a first sentence too long by itself is cut at a word.
 */
export function cleanExplanation(raw: string, chat = "", providers?: readonly string[]): string {
  const sentences = sentencesOf(plainExplanation(raw, chat, providers)).slice(0, 2);
  let text = "";
  for (const sentence of sentences) {
    const next = text ? `${text} ${sentence}` : sentence;
    if (next.length > EXPLANATION_LIMIT) break;
    text = next;
  }
  // Still well past about 25 words after its one retry: the first sentence says what.
  const first = sentences[0] ?? "";
  if (
    text !== first &&
    words(text) > EXPLANATION_MAX_WORDS &&
    words(first) <= EXPLANATION_MAX_WORDS
  )
    return first;
  if (text) return text;
  const start = first.slice(0, EXPLANATION_LIMIT - 1).replace(/\s+\S*$/, "");
  return start ? `${start.replace(/[\s,;:]+$/, "")}…` : "";
}

/**
 * An empty folder of the explanation's own, made and removed synchronously: Node's file thread
 * pool can be full of reads waiting on a macOS privacy prompt (a workspace under Documents before
 * the person answers it), and an explanation must not wait behind them.
 */
export function explanationFolder(): { path: string; remove: () => void } {
  const path = mkdtempSync(join(tmpdir(), "concors-explain-"));
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}

/** The provider's own small model, run apart from every conversation. */
export const providerExplainer: ExplainModel = async ({ provider, prompt, signal }) => {
  // To check the card without explanations, as when the model is unreachable.
  if (process.env["CONCORS_EXPLAIN_FAIL"] === "1") throw new Error("Explanations are turned off");
  const model = EXPLAIN_MODELS[provider];
  if (!model) throw new Error(`No explanation model for ${provider}`);
  if (provider === "claude") return claudeExplain(model, prompt, signal);
  return codexExplain(model, prompt, signal);
};

/**
 * Claude Code's small model with no tools, no settings, hooks or instructions from the machine,
 * and no saved session, in an empty folder of its own (never a workspace, so no folder prompts).
 */
async function claudeExplain(model: string, prompt: string, signal: AbortSignal) {
  const folder = explanationFolder();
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
        cwd: folder.path,
        tools: [],
        maxTurns: 1,
        settingSources: [],
        persistSession: false,
        systemPrompt: "You explain, in plain words, what a coding chat is waiting on a person for.",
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
    folder.remove();
  }
}

/** Codex's small model, one turn, read-only, in an empty folder of its own. */
async function codexExplain(model: string, prompt: string, signal: AbortSignal) {
  const folder = explanationFolder();
  const out = join(folder.path, "answer.txt");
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
      folder.path,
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
    folder.remove();
  }
}

/** An explanation as `read` gives it: none to show when failed, with the model's pick when it gave one. */
export interface ExplanationRead {
  status: "ready" | "failed" | "skipped";
  text?: string;
  pick?: string;
  risk?: "safe" | "risky";
  why?: string;
  /** For a question with no choices, the answer Supervisor would give (see `pickRules`). */
  answer?: string;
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
  /** Which instructions it was written under (see `EXPLANATION_VERSION`). */
  version?: number;
  /** Whether the first answer broke a rule and the model was asked once more. */
  retried?: boolean;
  /** The small model's pick and its safe or risky judgement (see `pickLines`), from version 9. */
  pick?: string;
  risk?: "safe" | "risky";
  why?: string;
  /** For a question with no choices, the answer Supervisor would give, from version 10. */
  answer?: string;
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
export const EXPLANATIONS_KEPT = 500;

/**
 * Each waiting item's explanation, asked for once: saved under the item's key as it arrives or
 * fails, and every later read reuses it. A failed call is never asked again, and one that takes
 * longer than the timeout counts as failed. Without a model, nothing is asked or saved.
 */
/**
 * Explanations written at once. Each runs a CLI process of its own (Claude Code or Codex), so a
 * burst of approvals across many chats must not start one each together, which on a small machine
 * could take the memory its agents need; the rest wait their turn.
 */
export const EXPLAIN_CONCURRENCY = 2;

export class Explanations {
  private readonly running = new Map<string, Promise<void>>();
  private active = 0;
  private readonly waiting: (() => void)[] = [];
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
    this.prune(entries);
  }

  private prune(entries = this.store.supervisorRecordEntries(PREFIX)): void {
    if (entries.length <= EXPLANATIONS_KEPT) return;
    const old = [...entries]
      .sort((a, b) =>
        String((b.value as ExplanationRecord).at).localeCompare(
          String((a.value as ExplanationRecord).at),
        ),
      )
      .slice(EXPLANATIONS_KEPT);
    this.store.deleteSupervisorRecords(old.map((entry) => entry.key));
  }

  /** Whether this item was ever asked for under the current instructions. */
  known(key: string): boolean {
    if (this.running.has(key)) return true;
    return this.record(key)?.version === EXPLANATION_VERSION;
  }

  record(key: string): ExplanationRecord | undefined {
    return this.store.supervisorRecord(PREFIX + key) as ExplanationRecord | undefined;
  }

  /** Asks for an item's explanation, unless it ever was. */
  start(key: string, provider: string, context: () => ExplainContext): void {
    if (!this.model || this.known(key)) return;
    const at = new Date().toISOString();
    const save = (record: Omit<ExplanationRecord, "provider" | "at">) =>
      this.store.saveSupervisorRecord(PREFIX + key, {
        provider,
        at,
        version: EXPLANATION_VERSION,
        ...record,
      });
    save({ status: "pending" });
    this.prune();
    const controller = new AbortController();
    let started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const model = this.model;
    const run = (async () => {
      // Its time starts with its turn, not while it waits for one.
      await this.slot();
      started = Date.now();
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("timeout"));
        }, this.timeoutMs);
      });
      // Settled by the race below or never needed; it must not surface as unhandled.
      timeout.catch(() => undefined);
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
          ...(judged.answer ? { answer: judged.answer } : {}),
        });
        // Checked as the model wrote it: the provider's name is a rule broken, which the final
        // clean-up below only papers over.
        const plain = (text: string) => plainExplanation(text, facts.chat);
        const first = plain(judged.text);
        // A question's that would only restate it is none: the question is the card's title.
        const restates = (text: string) =>
          facts.kind === "question" &&
          (new RegExp(`^${NO_EXPLANATION}\\.?$`, "i").test(text.trim()) ||
            repeated(text, facts).includes("the question"));
        const meta = (retried: boolean) => ({
          ...judgement(),
          model: out.model,
          ...(costUsd === undefined ? {} : { costUsd }),
          ms: Date.now() - started,
          ...(retried ? { retried } : {}),
        });
        if (first && restates(first)) return save({ status: "skipped", ...meta(false) });
        // Asked before any work, a question's line says only that: the model's guess at why tends
        // to read as the chat being stuck. Its pick and its suggested answer still stand.
        if (first && questionBeforeWork(facts))
          return save({ status: "ready", text: QUESTION_BEFORE_WORK, ...meta(false) });
        // Over the limit, or breaking a rule: asked once more with the limit restated and what
        // to leave out, then cut at a whole sentence.
        const repeats = first ? repeated(first, facts) : [];
        const retried = !!first && (!fitsExplanation(first) || repeats.length > 0);
        if (retried) {
          out = await ask(shorterPrompt(prompt, first, repeats));
          if (out.costUsd !== undefined) costUsd = (costUsd ?? 0) + out.costUsd;
          const again = pickLines(out.text);
          judged = { ...judged, ...again };
          if (restates(plain(again.text))) return save({ status: "skipped", ...meta(true) });
        }
        const text = withoutClosingQuestion(
          cleanExplanation(judged.text, facts.chat, facts.providers),
        );
        if (!text) throw new Error("Empty explanation");
        save({ status: "ready", text, ...meta(retried) });
      } catch (error) {
        save({
          status: "failed",
          reason: error instanceof Error ? error.message.slice(0, 300) : "failed",
          ms: Date.now() - started,
        });
      } finally {
        clearTimeout(timer);
        this.running.delete(key);
        this.release();
      }
    })();
    this.running.set(key, run);
  }

  /** Waits for one of the `EXPLAIN_CONCURRENCY` places; a place freed goes straight to the next. */
  private async slot(): Promise<void> {
    if (this.active < EXPLAIN_CONCURRENCY) {
      this.active++;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }

  /**
   * One answer to a prompt from the same small model, within the same timeout and the same limit
   * on models running at once: the Supervisor's suggestions (see `suggest.ts`) and chats' short
   * titles. Rejects without a model, past the timeout, or when it fails.
   */
  async ask(provider: string, prompt: string): Promise<string> {
    if (!this.model) throw new Error("no model");
    const model = this.model;
    await this.slot();
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        model({ provider, prompt, signal: controller.signal }).then((out) => out.text),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error("timeout"));
          }, this.timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      this.release();
    }
  }

  /** The item's explanation once it is written, skipped or has failed; failed when never asked. */
  async read(key: string): Promise<ExplanationRead> {
    await this.running.get(key);
    const record = this.record(key);
    const judged = {
      ...(record?.pick ? { pick: record.pick } : {}),
      ...(record?.risk ? { risk: record.risk } : {}),
      ...(record?.why ? { why: record.why } : {}),
      ...(record?.answer ? { answer: record.answer } : {}),
    };
    if (record?.status === "skipped") return { status: "skipped", ...judged };
    return record?.status === "ready" && record.text
      ? { status: "ready", text: record.text, ...judged }
      : { status: "failed" };
  }
}
