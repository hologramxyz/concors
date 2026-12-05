/*
 * A chat's short title: two to five words naming its task ("Notes file", "Test run"), written by the
 * small model shortly after the first message. Until then, and whenever that fails, the first five
 * words of the message with an ellipsis. Never the whole message.
 */

/** At most this many words in a title. */
export const TITLE_WORDS = 5;
/** And at most this many characters, for one very long word. */
const TITLE_LENGTH = 60;

const trailing = /[\s.,;:!?…\-–—]+$/u;

/** The words of a message's first line that says something, its references left out. */
function words(message: string): string[] {
  const line =
    message
      .split("\n")
      .map((entry) => entry.trim())
      .find(Boolean) ?? "";
  return line.split(/\s+/).filter(Boolean);
}

/**
 * The title a chat has until the model's is written, or when it cannot be: the message's first five
 * words, with an ellipsis when there is more; a short message is its own title. No trailing
 * punctuation either way.
 */
export function titleFallback(message: string): string {
  const all = words(message);
  const kept = all.slice(0, TITLE_WORDS).join(" ").replace(trailing, "");
  const cut = kept.length > TITLE_LENGTH ? kept.slice(0, TITLE_LENGTH).replace(trailing, "") : kept;
  return all.length > TITLE_WORDS || cut.length < kept.length ? `${cut}…` : cut;
}

/**
 * Whether a chat's name is the one chats were given before short titles: its whole first line, cut
 * at 80 characters, longer than a title may be.
 */
export function fullMessageTitle(name: string, message: string): boolean {
  const line = message.split("\n")[0]?.slice(0, 80) ?? "";
  return name === line && (words(line).length > TITLE_WORDS || line.length > TITLE_LENGTH);
}

/** What the small model is asked: the chat's first message, and a title in its words. */
export function titlePrompt(message: string): string {
  return [
    "Give a chat a short title that names its task, from its first message below.",
    `Use 2 to ${TITLE_WORDS} plain words, like "Notes file", "Test run" or "Fix cart total". No quotes, no names of people, and no punctuation at the end.`,
    "Answer with one line: TITLE: <the title>",
    "",
    "First message:",
    message.slice(0, 2000),
  ].join("\n");
}

/** The model's title, or null when it gave none that fits. */
export function parseTitle(text: string): string | null {
  const line = text
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => /^TITLE:/i.test(entry));
  if (!line) return null;
  const title = line
    .replace(/^TITLE:\s*/i, "")
    .replace(/^["'`“‘*]+|["'`”’*]+$/gu, "")
    .replace(trailing, "")
    .replace(/\s+/g, " ")
    .trim();
  const count = title.split(" ").filter(Boolean).length;
  if (count < 2 || count > TITLE_WORDS || title.length > TITLE_LENGTH) return null;
  return title;
}
