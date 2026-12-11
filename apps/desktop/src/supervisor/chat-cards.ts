import { createContext } from "react";
import {
  SUPERVISOR_RESULT_TITLE,
  SUPERVISOR_STATUS_TITLE,
  type AgentItem,
  type SupervisorStatusItem,
} from "@concors/protocol";

/** How many chat cards an answer shows; the rest are "and N more", opening Overview. */
export const CARDS_SHOWN = 5;

/** The chats an answer mentions, once each in its order: the first five, and how many more. */
export function cardChats(items: readonly SupervisorStatusItem[]): {
  shown: SupervisorStatusItem[];
  more: number;
} {
  const chats = items.filter(
    (entry, index) => items.findIndex((other) => other.sessionId === entry.sessionId) === index,
  );
  return { shown: chats.slice(0, CARDS_SHOWN), more: Math.max(0, chats.length - CARDS_SHOWN) };
}

/** Whether an item is one of the Supervisor's answers: a status message or what an allow did. */
export function isAnswer(item: AgentItem): boolean {
  return (
    item.kind === "system" &&
    (item.title === SUPERVISOR_STATUS_TITLE || item.title === SUPERVISOR_RESULT_TITLE)
  );
}

/** The newest answer in a timeline, the only one that keeps its chat cards. */
export function latestAnswer(view: readonly AgentItem[]): string | null {
  return view.findLast(isAnswer)?.id ?? null;
}

/** The id of the newest answer the timeline shows; older answers keep their words, not cards. */
export const LatestAnswerContext = createContext<string | null>(null);

/**
 * The workspace a card names before its chat ("Workspace / Chat"): only where another card in the
 * same answer has the same chat name, as Overview rows tell same-named chats apart.
 */
export function cardWorkspace(
  entry: SupervisorStatusItem,
  shown: readonly SupervisorStatusItem[],
): string | null {
  const twin = shown.some(
    (other) => other.sessionId !== entry.sessionId && other.chat === entry.chat,
  );
  return twin && entry.workspace ? entry.workspace : null;
}

/**
 * Opens the Needs you dialog on a chat's waiting item, from a line of the Supervisor's Needs you
 * message, stepping through the message's chats in its order; false when that chat no longer
 * waits. Absent on a phone, which has no dialog.
 */
export const ReviewChatContext = createContext<
  ((sessionId: string, order: readonly string[]) => boolean) | null
>(null);

/**
 * Tells the Supervisor's page what a Needs you message lists, its chats in order (null once it is
 * gone), so its "Needs you N" pill opens the dialog on the first item of the newest one.
 */
export const NeedsYouOrderContext = createContext<
  ((itemId: string, at: string, sessions: readonly string[] | null) => void) | null
>(null);

/**
 * The Needs you items snoozed now, as "session key" (see `useSnoozed`): a Needs you message leaves
 * them out until they are back.
 */
export const SnoozedContext = createContext<ReadonlySet<string>>(new Set());
