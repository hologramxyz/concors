import {
  SUPERVISOR_STATUS_EMPTY,
  allowAllLine,
  supervisorStatusGroups,
  type SupervisorStatus,
  type SupervisorStatusItem,
} from "@concors/protocol";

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

/** "My pick: allow", "My pick: Blue". */
export const pickLine = (pick: string) => `My pick: ${pick}`;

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
      const pick = item.pick ? ` ${pickLine(item.pick)}.` : "";
      const why = item.why ? ` ${item.why}` : "";
      lines.push(`${number}. ${chat} ${item.text}${pick}${why}${outcome}`);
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
