import { useSyncExternalStore, type ReactNode } from "react";
import type { AgentInfo } from "@concors/protocol";
import { Elapsed } from "@/agents/activity";
import { formatDuration } from "@/agents/duration";
import { failureWords } from "@/agents/failure-words";
import { briefLine } from "./brief";
import { pendingNeeds, queuePaused } from "./overview-model";
import { waitingWords } from "./paused-notice";
import { ApprovalAction } from "./quick-approval";

/**
 * One session a bot owns, read the same way wherever it is listed: the Overview panel, the
 * Supervisor's chat, a bot's own chat (as a compact row) and the Kanban (as a card). Each has one
 * state, worked out from the session itself rather than from where it is listed, so a failure keeps
 * its mark and Try again after it is seen, and a stopped chat never reads as finished. The actions
 * are the same in every place; only "Ask" keeps its page's own target.
 */
export type SessionKind =
  "working" | "approval" | "question" | "request" | "failed" | "paused" | "stopped" | "done";

export const SESSION_WORD: Record<SessionKind, string> = {
  working: "Working",
  approval: "Needs your approval",
  question: "Needs your answer",
  request: "Needs your answer",
  failed: "Failed",
  paused: "Queue paused",
  stopped: "Stopped",
  done: "Finished",
};

/** What waits on the person: these wear the yellow dot, a failure the red one. */
export const waitsOnPerson = (kind: SessionKind) =>
  kind === "approval" || kind === "question" || kind === "request" || kind === "paused";

export function sessionKind(agent: AgentInfo): SessionKind {
  const pending = agent.pending[0];
  if (pending)
    return pending.kind === "approval"
      ? "approval"
      : pending.kind === "questions"
        ? "question"
        : "request";
  if (agent.status === "failed") return "failed";
  if (queuePaused(agent)) return "paused";
  if (agent.status === "working" || agent.status === "starting") return "working";
  if (agent.status === "interrupted") return "stopped";
  return "done";
}

/**
 * Answers the person gave to a question, by session, with the turn they answered: a finished turn
 * that asked shows what was answered, not what was asked. Only this window's answers are known: the
 * daemon keeps them in the chat's own history, which no list reads.
 */
const given = new Map<string, { turnId: string | null; text: string }>();
let givenVersion = 0;
const givenListeners = new Set<() => void>();

export function rememberAnswer(
  agent: Pick<AgentInfo, "id" | "turnId">,
  answers: Record<string, string[]> | undefined,
) {
  const text = Object.values(answers ?? {})
    .flat()
    .map((value) => value.trim())
    .filter(Boolean)
    .join(", ");
  if (!text) return;
  given.set(agent.id, { turnId: agent.turnId, text });
  givenVersion++;
  for (const listener of givenListeners) listener();
}

function useGivenAnswer(agent: AgentInfo): string | null {
  useSyncExternalStore(
    (listener) => {
      givenListeners.add(listener);
      return () => givenListeners.delete(listener);
    },
    () => givenVersion,
  );
  const entry = given.get(agent.id);
  return entry && entry.turnId === agent.turnId ? entry.text : null;
}

/**
 * A short plain title for a request: its first sentence, cut at a word with an ellipsis when it is
 * still longer than `max` characters.
 */
export function shortTitle(text: string, max = 60): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  const sentence = /^(.+?[.!?])(\s|$)/.exec(line)?.[1] ?? line;
  if (sentence.length <= max) return sentence;
  const cut = sentence.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  const kept = (space > max / 2 ? cut.slice(0, space) : sentence.slice(0, max)).replace(
    /[.,:;\s]+$/,
    "",
  );
  return `${kept}…`;
}

/** What a session says beside its state, as plain text where it can be. */
export interface SessionWords {
  kind: SessionKind;
  word: string;
  /** The line under the title: what it needs, is doing, said, or why it failed. */
  line: ReactNode;
  /** For a title attribute or a label: the line as text, when it is text. */
  lineText: string;
  /** Under the state: elapsed while working, how long a finished turn worked. */
  meta: ReactNode;
}

/**
 * An earlier piece of work in a session that has had more since: it keeps how that piece ended,
 * not what the session is doing now.
 */
export interface SessionOutcome {
  kind: Extract<SessionKind, "done" | "failed" | "stopped">;
  /** Its reply's gist, or its error for a failure. */
  text: string;
}

export function useSessionWords(
  agent: AgentInfo,
  /** Its latest reply's gist, from its brief or notice; "" when none is known yet. */
  update: string,
  /** What its current turn was asked, standing in while it has said nothing. */
  task: string,
  short: (path: string) => string = (path) => path,
  outcome: SessionOutcome | null = null,
): SessionWords {
  const answer = useGivenAnswer(agent);
  if (outcome) {
    const text = outcome.kind === "failed" ? failureWords(outcome.text) : briefLine(outcome.text);
    return {
      kind: outcome.kind,
      word: SESSION_WORD[outcome.kind],
      line: text,
      lineText: text,
      meta: null,
    };
  }
  const kind = sessionKind(agent);
  const pending = agent.pending[0];
  const needs = pending ? pendingNeeds(pending, agent.engine ?? agent.provider) : null;
  let line: ReactNode;
  let lineText: string;
  if (kind === "approval" || kind === "request") {
    // Codex gives the tool's name as the reason, which is no words of its own.
    const said = needs?.description !== needs?.verb ? needs?.description : undefined;
    lineText =
      said ||
      [needs?.verb, needs?.path ? short(needs.text) : needs?.text].filter(Boolean).join(" ");
    line =
      needs && !said ? (
        <ApprovalAction needs={needs} short={short} ink="text-foreground" />
      ) : (
        lineText
      );
  } else if (kind === "question") lineText = line = needs?.text ?? "";
  else if (kind === "failed") lineText = line = failureWords(agent.error);
  else if (kind === "paused") lineText = line = waitingWords(agent.queue?.length ?? 0);
  else if (kind === "working") lineText = line = briefLine(update || task);
  else if (kind === "done") lineText = line = answer ?? briefLine(update);
  else lineText = line = briefLine(update);
  const worked =
    kind === "done" && agent.turnStartedAt
      ? (Date.parse(agent.updatedAt) - Date.parse(agent.turnStartedAt)) / 1000
      : null;
  const meta =
    kind === "working" ? (
      <Elapsed startedAt={agent.turnStartedAt} />
    ) : worked !== null && Number.isFinite(worked) && worked >= 0 ? (
      <span data-session-worked="" className="shrink-0 text-xs text-muted-foreground tabular-nums">
        Worked for {formatDuration(worked)}
      </span>
    ) : null;
  return { kind, word: SESSION_WORD[kind], line, lineText, meta };
}
