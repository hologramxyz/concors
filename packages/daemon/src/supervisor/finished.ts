/**
 * The Supervisor's one sentence when chats it watches finish with nothing needed from the person:
 * "Game QA finished: the tests pass.", or for several at once "Release editor and Game QA finished:
 * the notes are drafted and the tests pass.". Each chat's short outcome comes from the small model,
 * asked once per chat, from the chat's own last message.
 */

/** How many words the outcome may take after "finished:". */
const OUTCOME_WORDS = 10;

/** What the small model is asked: the chat's last message, and its outcome in a few words. */
export function finishedPrompt(chat: string, reply: string): string {
  return [
    `A chat called "${chat}" just finished its work. From its last message below, say what came of it in a few plain words, like "the tests pass", "the notes are updated" or "it found 3 broken links".`,
    `Use at most ${OUTCOME_WORDS} words, lower case, no code, no file paths, no names of tools or models, and no punctuation at the end. If its message does not say, answer NONE.`,
    "Answer with one line: OUTCOME: <the outcome>",
    "",
    "Last message:",
    reply.slice(0, 3000),
  ].join("\n");
}

/**
 * What came of a chat: a few plain words, `NO_CHANGES` when its last message says nothing useful,
 * or null when that could not be learnt (the small model failed or answered off form), which only
 * names it.
 */
export const NO_CHANGES: unique symbol = Symbol("no changes");
export type Outcome = string | typeof NO_CHANGES | null;

/** The model's outcome: its words, `NO_CHANGES` for NONE, or null when it gave none that fits. */
export function parseOutcome(text: string): Outcome {
  const line = text
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => /^OUTCOME:/i.test(entry));
  if (!line) return null;
  const outcome = line
    .replace(/^OUTCOME:\s*/i, "")
    .replace(/^["'“‘*]+|["'”’*]+$/gu, "")
    .replace(/[.!;:,]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (/^none$/i.test(outcome)) return NO_CHANGES;
  if (!outcome || /[`\\/<>]/.test(outcome)) return null;
  if (outcome.split(" ").length > OUTCOME_WORDS) return null;
  return outcome.replace(/^./, (c) => c.toLowerCase());
}

/** "a", "a and b", "a, b and c". */
function list(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** "Game QA", "Game QA and HUD polish", "Game QA, HUD polish and 2 more". */
function names(chats: readonly string[]): string {
  if (chats.length <= MOST_SAID) return list(chats);
  return `${chats.slice(0, 2).join(", ")} and ${chats.length - 2} more`;
}

/** Up to this many chats finishing together are each said with what came of them; more are named. */
export const MOST_SAID = 3;

/**
 * What the Supervisor says for chats that finished together. One chat: "Game QA finished: the tests
 * pass.", "HUD polish finished with no changes.", or "Game QA finished." when its outcome is unknown.
 * Several with the same outcome, or none known, share one sentence: "Game QA and HUD polish
 * finished: the tests pass.", "Game QA and Release editor finished.". Several with different
 * outcomes get a short sentence each, in the same message: "Game QA finished: the tests pass.
 * Release editor finished with no changes.". More than `MOST_SAID` are only named.
 */
export function finishedSentence(chats: readonly { name: string; outcome: Outcome }[]): string {
  const all = names(chats.map((chat) => chat.name));
  if (chats.length > MOST_SAID) return `${all} finished.`;
  const one = (who: string, outcome: Outcome) =>
    typeof outcome === "string"
      ? `${who} finished: ${outcome}.`
      : outcome === NO_CHANGES
        ? `${who} finished with no changes.`
        : `${who} finished.`;
  const [first] = chats;
  if (!first) return "";
  const shared = chats.every((chat) => chat.outcome === first.outcome);
  if (shared) return one(all, first.outcome);
  return chats.map((chat) => one(chat.name, chat.outcome)).join(" ");
}
