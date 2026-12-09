import type { AgentItem, AgentPending } from "@concors/protocol";
import { needsTitle, pendingNeeds } from "./overview-model";

/**
 * Supervisor's note that a chat it watches is no longer waiting on a request: posted under the
 * request's own notice ID, so it takes that notice's place once the request is answered. The
 * daemon writes it as one sentence and the request's action as a quote; the chat draws it as one
 * row. It is read by its title, its ID and the quote, and anything not in that shape is drawn as
 * the daemon wrote it. Of the sentence, only the daemon's two fixed phrases are read, to tell an
 * approval from a question; one with neither is a request of either kind.
 */
export const ANSWERED_TITLE = "Input no longer pending";

/** `supervisor-watch:<supervisor>:<session>:input:<turn>:<request>`, as the daemon names it. */
const NOTICE_ID = /^supervisor-watch:[^:]+:([^:]+):input:.+:([^:]+)$/;

/** A file request as the daemon names it: its tool, then the file's name ("Write haiku.txt"). */
const FILE_ACTION = /^(?:Write|Edit|MultiEdit|NotebookEdit|Read|File operation) [^\n/\\]+$/;

export type AnsweredKind = "approval" | "question" | "request";

export interface AnsweredNotice {
  sessionId: string;
  kind: AnsweredKind;
  /** What the request was for, in full: a command, a file request, or a question's text. */
  action: string;
  /** A command (drawn in monospace), rather than a file request or a question. */
  command: boolean;
  /** How it was answered, when the daemon says: "Allowed once", "Declined" or "Answered". */
  outcome: AnsweredOutcome | null;
  /**
   * What it asked in short, as the Needs you dialog titles it ("Write haiku.txt", "Run pnpm
   * test"), from the request newer daemons keep with the notice; null without one.
   */
  title: string | null;
}

/** The dialog's title for the request a notice keeps as its detail: `{engine, pending}` as JSON. */
function keptTitle(detail: string): string | null {
  if (!detail) return null;
  try {
    const kept = JSON.parse(detail) as { engine?: unknown; pending?: Partial<AgentPending> };
    const pending = kept.pending;
    // Only the fields the title reads are checked; the daemon wrote the rest.
    if (
      !pending ||
      !["approval", "questions", "elicitation"].includes(pending.kind ?? "") ||
      typeof pending.summary !== "string" ||
      typeof pending.detail !== "string" ||
      !Array.isArray(pending.questions)
    )
      return null;
    // Only Codex's requests are read differently; a harness left unsaid is read as any other.
    const engine = typeof kept.engine === "string" ? kept.engine : "";
    return needsTitle(pendingNeeds(pending as AgentPending, engine)).trim() || null;
  } catch {
    return null;
  }
}

export type AnsweredOutcome = "Allowed once" | "Declined" | "Answered";
const OUTCOME = /\n\n(Allowed once|Declined|Answered)\.$/;

/** The daemon's words for each kind: "is no longer waiting for that approval" or "…that input". */
function kindOf(sentence: string): AnsweredKind {
  if (sentence.includes("that approval")) return "approval";
  if (sentence.includes("that input")) return "question";
  return "request";
}

export function answeredNotice(
  item: Pick<AgentItem, "kind" | "title" | "id" | "text" | "origin"> &
    Partial<Pick<AgentItem, "detail">>,
): AnsweredNotice | null {
  if (item.kind !== "system" || !item.origin || item.title !== ANSWERED_TITLE) return null;
  const sessionId = NOTICE_ID.exec(item.id)?.[1];
  if (!sessionId) return null;
  // The sentence, a blank line, then every line of the action quoted.
  const gap = item.text.indexOf("\n\n");
  if (gap < 0) return null;
  // Newer daemons end with how it was answered, after the quote.
  const said = OUTCOME.exec(item.text);
  const outcome = said && said.index > gap ? (said[1] as AnsweredOutcome) : null;
  const body = item.text.slice(gap + 2, outcome && said ? said.index : undefined);
  const lines = body.split("\n");
  if (!lines.every((line) => line.startsWith(">"))) return null;
  const action = lines
    .map((line) => line.replace(/^> ?/, ""))
    .join("\n")
    .trim();
  if (!action) return null;
  const kind = kindOf(item.text.slice(0, gap));
  return {
    sessionId,
    kind,
    action,
    command: kind !== "question" && !FILE_ACTION.test(action),
    outcome,
    title: keptTitle(item.detail ?? ""),
  };
}

/** "3 approvals answered", "2 questions answered", or "4 requests answered" for a mixed run. */
export function answeredSummary(items: readonly Parameters<typeof answeredNotice>[0][]): string {
  const kinds = new Set(items.map((item) => answeredNotice(item)?.kind ?? "request"));
  const [only] = kinds;
  const noun = kinds.size === 1 && only !== "request" ? only : "request";
  return `${items.length} ${noun}s answered`;
}

/**
 * Folds each run of two or more answered notices that sit next to each other into its first
 * one's row, while keeping them visible beside normal tool activity. `known` says whether a notice's
 * chat can be named; one that cannot is drawn as written, so it ends a run. A fold of result rows
 * (see `finishedFolds`) carries its first notice's ID and text, which may be an answered one's: it
 * ends a run too.
 */
export function answeredRuns<T extends AgentItem & { answered?: T[]; earlierResults?: T[] }>(
  view: readonly T[],
  known: (sessionId: string) => boolean,
): T[] {
  const out: T[] = [];
  let run: T[] = [];
  const flush = () => {
    const [first] = run;
    if (first && run.length > 1) out.push({ ...first, answered: run } as T);
    else out.push(...run);
    run = [];
  };
  for (const entry of view) {
    const notice = answeredNotice(entry);
    if (notice && !entry.earlierResults && known(notice.sessionId)) run.push(entry);
    else {
      flush();
      out.push(entry);
    }
  }
  flush();
  return out;
}
