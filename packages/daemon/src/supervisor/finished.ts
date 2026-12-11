/**
 * The Supervisor's one sentence when chats it watches finish with nothing needed from the person:
 * "Game QA finished: the tests pass.", or for several at once "Game QA and HUD polish finished.".
 * The short outcome comes from the small model, asked once, from the chat's own last message.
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

/** The model's outcome, or null when it gave none that fits. */
export function parseOutcome(text: string): string | null {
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
  if (!outcome || /^none$/i.test(outcome) || /[`\\/<>]/.test(outcome)) return null;
  if (outcome.split(" ").length > OUTCOME_WORDS) return null;
  return outcome.replace(/^./, (c) => c.toLowerCase());
}

/** "Game QA", "Game QA and HUD polish", "Game QA, HUD polish and 2 more". */
function names(chats: readonly string[]): string {
  if (chats.length <= 1) return chats[0] ?? "";
  if (chats.length <= 3) return `${chats.slice(0, -1).join(", ")} and ${chats.at(-1)}`;
  return `${chats.slice(0, 2).join(", ")} and ${chats.length - 2} more`;
}

/** The sentence: the outcome only when one chat finished. */
export function finishedSentence(chats: readonly string[], outcome?: string | null): string {
  if (chats.length === 1 && outcome) return `${chats[0]} finished: ${outcome}.`;
  return `${names(chats)} finished.`;
}
