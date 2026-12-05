import { QUICK_PILLS_MAX, type SupervisorStatusItem } from "@concors/protocol";
import { asksForStatus } from "./status.ts";

/*
 * What the person might send the Supervisor next: up to three short messages for the pills above
 * its composer, and the one most likely for its reply box. Written by the same small model that
 * writes each waiting item's explanation and pick (see `explain.ts`), from the latest status message
 * and the conversation's last few messages. Never a message that answers a request for the person:
 * allowing goes through the pills the daemon works out itself, never through the model.
 */

/** How long a suggestion may be, in characters. */
export const SUGGESTION_LIMIT = 60;

/** What the model is given: the latest status message's items, and the last few messages. */
export interface SuggestContext {
  /** The latest status message's items, each saying whether it still waits. */
  items: readonly (SupervisorStatusItem & { waiting: boolean })[];
  /** The conversation's last messages, oldest first. */
  messages: readonly { from: "person" | "supervisor"; text: string }[];
}

const cut = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** The model's whole prompt: its task, then only what it is given. */
export function suggestPrompt(context: SuggestContext): string {
  const items = context.items.map((item) => {
    const state =
      item.outcome ??
      (item.group === "finished" ? "finished" : item.waiting ? "waiting" : "answered");
    const pick = item.pick ? ` Pick: ${item.pick}.` : "";
    const why = item.why ? ` ${item.why}` : "";
    return `- ${item.workspace ? `${item.workspace} / ` : ""}${item.chat} ${item.text} (${state}, ${item.group === "your-call" ? "risky" : item.group === "need-you" ? "safe" : "done"}).${pick}${why}`;
  });
  return [
    `A person supervises coding bots through a Supervisor chat. Suggest up to ${QUICK_PILLS_MAX} short messages the person is likely to send the Supervisor next, each under ${SUGGESTION_LIMIT} characters and about six words, in the person's own voice, such as "What's going on?", "Why decline the push?" or "Show what finished".`,
    "Rules: plain text only, no quotes, no markdown. Ask about or ask for something the facts below make relevant. Never suggest allowing, approving, accepting, running or confirming anything, and never answer a request: the person does that with the buttons. Name a chat or a command in a word or two, never a path.",
    "Write each on its own line as: MESSAGE: <the message>",
    "Then one last line: NEXT: <the one message the person is most likely to send next>, or NEXT: NONE when no one message stands out.",
    "",
    "Latest status message:",
    ...(items.length ? items : ["- nothing listed"]),
    "",
    "Last messages:",
    ...(context.messages.length
      ? context.messages.map(
          (m) =>
            `${m.from === "person" ? "Person" : "Supervisor"}: ${cut(m.text.replace(/\s+/g, " ").trim(), 300)}`,
        )
      : ["none yet"]),
  ].join("\n");
}

/** A suggestion that would answer a request for the person, which pills never send. */
const ANSWERS =
  /^(?:please\s+)?(?:allow|approve|accept|decline|deny|reject|confirm|grant|run|go ahead|yes|no|ok(?:ay)?|sure|do it|ship it|merge|push|deploy|delete|remove)\b/i;

/** One line the model wrote, as a pill or the reply box would send it; null when it should not be. */
export function suggestion(raw: string): string | null {
  const text = raw
    .replace(/[*_`]+/g, "")
    .replace(/^["'“‘\s]+|["'”’\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /^none\.?$/i.test(text) || text.length > SUGGESTION_LIMIT) return null;
  if (ANSWERS.test(text)) return null;
  return text;
}

/** The model's answer read: up to three messages, distinct, and the likeliest when it named one. */
export function suggestionLines(
  raw: string,
  /** The Supervisor has just summarised: asking what is going on again is never suggested. */
  summarised = false,
): { messages: string[]; next?: string } {
  const read = (line: string) => {
    const text = suggestion(line);
    return text && summarised && asksForStatus(text) ? null : text;
  };
  const messages: string[] = [];
  for (const match of raw.matchAll(/^\s*\**MESSAGE\**\s*:\s*(.+?)\s*$/gim)) {
    const text = read(match[1] ?? "");
    if (text && !messages.some((m) => m.toLowerCase() === text.toLowerCase())) messages.push(text);
    if (messages.length === QUICK_PILLS_MAX) break;
  }
  const said = /^\s*\**NEXT\**\s*:\s*(.+?)\s*$/im.exec(raw)?.[1];
  const next = said ? read(said) : null;
  return { messages, ...(next ? { next } : {}) };
}
