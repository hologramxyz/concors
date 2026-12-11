import {
  SUPERVISOR_STATUS_EMPTY,
  allowAllLine,
  supervisorStatusGroups,
  type SupervisorStatus,
  type SupervisorStatusItem,
} from "@concors/protocol";
import { PLAN_REVIEW, PLAN_WHERE, endSentence } from "./answer.ts";

/*
 * The Supervisor's status message: what needs the person, what needs their call, and what finished,
 * posted in its conversation when the person opens it and something changed since they last looked,
 * or when they ask what is going on. Never on a timer, never twice for the same state.
 */

/** Where the last look is kept: the state it showed, so the same state is never posted twice. */
export const LOOKED_RECORD = "status:looked";

/**
 * A short message asking what is going on, in the person's words: "what's going on?", "any
 * updates?", "status", "catch me up". A longer message is an instruction, not this question.
 */
export function asksForStatus(message: string): boolean {
  const text = message
    .trim()
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[?!.\s]+$/g, "");
  if (!text || text.length > 60) return false;
  return [
    /^(?:hey |hi |so |ok |okay )?(?:what'?s|whats|what is|what are) (?:going on|happening|up|new|the status|the latest)(?: (?:now|today|with (?:my |the )?(?:chats|bots|work|everything)))?$/,
    /^(?:any |got any )?(?:status|updates?|news|progress)(?: update| report)?$/,
    /^(?:give me |get me )?(?:a |the )?(?:status|status update|status report|sitrep|summary|rundown)$/,
    /^how(?:'s| is| are) (?:it|things|everything|work|my chats|the chats|my bots|the bots) going$/,
    /^what (?:needs|need) (?:me|my attention|my approval)$/,
    /^(?:catch me up|fill me in|what did i miss)$/,
    /^where (?:are we|are things|do things stand)$/,
  ].some((pattern) => pattern.test(text));
}

/** The state a status message would show, as one string: changes exactly when its items do. */
export function fingerprint(items: readonly SupervisorStatusItem[]): string {
  return items
    .map((item) => item.id)
    .sort()
    .join("\n");
}

const escape = (text: string) => text.replace(/[[\]*_`\\]/g, "");

/**
 * "My pick: allow", "My pick: Blue": lower case for the two answers, a choice in its own words, and
 * no full stop, as the app says it. So it always ends what it is in, with nothing after it.
 */
export const pickLine = (pick: string) => `My pick: ${pick}`;

/** A reason after "Your call:": no capital after the colon. */
const afterColon = (text: string) => text.replace(/^./, (c) => c.toLowerCase());

/**
 * The message as text: its headings with their counts, numbered items with the Supervisor's pick,
 * and one line per finished chat. The app draws it from its detail; this is what is saved and
 * copied.
 */
export function statusMarkdown(status: SupervisorStatus): string {
  const sections = supervisorStatusGroups(status.items);
  if (!sections.length) return SUPERVISOR_STATUS_EMPTY;
  let number = 0;
  const lines: string[] = [];
  for (const section of sections) {
    lines.push(`**${section.heading}**`, "");
    for (const item of section.items) {
      const chat = `[${escape(item.chat)}](concors://session/${item.sessionId})`;
      if (item.group === "finished") {
        lines.push(`- ${chat} ${item.text}`);
        continue;
      }
      number++;
      const outcome =
        item.outcome === "allowed"
          ? " Allowed."
          : item.outcome === "answered"
            ? " Already answered."
            : item.outcome === "declined"
              ? " Declined."
              : "";
      const why = item.why ? ` ${item.why}` : "";
      const pick = item.pick ? ` ${pickLine(item.pick)}` : "";
      lines.push(`${number}. ${chat} ${item.text}${why}${outcome}${pick}`);
    }
    lines.push("");
  }
  if (status.allowAll) lines.push(allowAllLine(status.allowAll));
  return lines.join("\n").trim();
}

/** The row "Allow all" leaves: "Left for you:" and each risky item with why. */
export function leftForYouMarkdown(items: readonly SupervisorStatusItem[]): string {
  return [
    "Left for you:",
    "",
    ...items.map(
      (item) =>
        `- [${escape(item.chat)}](concors://session/${item.sessionId}) ${item.text.replace(/\.$/, "")}, because ${(item.why ?? "it needs your call.").replace(/^./, (c) => c.toLowerCase())}`,
    ),
  ].join("\n");
}

/** The heading the Supervisor's model reads its current Overview under. */
export const OVERVIEW_HEADING = "Current Overview";

/**
 * The Overview as the original Supervisor's model reads it with each message: the same items the
 * status message lists (what waits on the person with its plain sentence, whether it is safe and
 * the pick; what is working; what is ready for review), and that this, not anything older in the
 * conversation, is what is so now.
 */
export function overviewContext(items: readonly SupervisorStatusItem[]): string {
  const chat = (item: SupervisorStatusItem) =>
    `[${escape(item.chat)}](concors://session/${item.sessionId})${item.workspace ? ` in ${escape(item.workspace)}` : ""}`;
  const sentence = (item: SupervisorStatusItem) =>
    endSentence(
      item.plain === PLAN_REVIEW ? `${PLAN_REVIEW} ${PLAN_WHERE}` : (item.plain ?? item.text),
    );
  const waiting = items.filter((item) => item.group === "need-you" || item.group === "your-call");
  const working = items.filter((item) => item.group === "working");
  const ready = items.filter((item) => item.group === "finished");
  const lines = [
    `${OVERVIEW_HEADING}, as of this message. It is the only source of truth for what waits on the person, what is working and what is ready for review, and it replaces anything earlier in this conversation, in notices or in tool results.`,
    "",
    waiting.length
      ? `Waiting on the person (${waiting.length}):`
      : "Waiting on the person: nothing.",
    ...waiting.map((item) => {
      // A question is never safe to allow nor the person's call: what it asks, and the pick. A
      // plan's sentence already says it is decided in its chat.
      if (item.kind === "question" || item.plain === PLAN_REVIEW)
        return `- ${chat(item)} ${sentence(item)}${item.pick ? ` ${pickLine(item.pick)}` : ""}`;
      const judged =
        item.group === "need-you"
          ? "Safe to allow."
          : `Your call${item.why ? `: ${afterColon(item.why)}` : "."}`;
      const pick = item.pick ? ` ${pickLine(item.pick)}` : "";
      return `- ${chat(item)} ${sentence(item)} ${judged}${pick}`;
    }),
    working.length ? `Working (${working.length}):` : "Working: nothing.",
    ...working.map((item) => `- ${chat(item)} ${item.text}`),
    ready.length ? `Ready for review (${ready.length}):` : "Ready for review: nothing.",
    ...ready.map((item) => `- ${chat(item)} ${item.text}`),
    "",
    waiting.length
      ? `Answer what needs the person, and why, from this Overview. ${waiting.length} ${waiting.length === 1 ? "item waits" : "items wait"} on the person, so never say nothing is waiting.`
      : "Answer what needs the person from this Overview: nothing waits on them now.",
    "You cannot allow, decline or answer anything yourself: the person does that in Overview or in the chat.",
  ];
  return lines.join("\n");
}
