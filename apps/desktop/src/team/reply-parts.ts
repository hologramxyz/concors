/**
 * A team bot's reply as chat: the bubbles it is drawn in, one per paragraph, so a few short
 * sentences read as a few messages rather than one block (the bot is asked to write that way).
 *
 * It splits only what reads as chat. A list, a quote, indented text or a code block stays with the
 * paragraph that introduces it, and a reply shaped like a document (headings, a table, or more
 * paragraphs than a chat turn has) stays one bubble, as it was written. Text still being written
 * splits the same way, so the stored reply that replaces it draws the very same bubbles.
 */
const FENCE = /^\s*(```|~~~)/;
const ATTACHED = /^(\s|[-*+] |\d+[.)] |>|```|~~~)/;
const DOCUMENT = /^(#{1,6} |\|)/m;
/** More than this many paragraphs is a document, not a chat turn. */
export const MAX_PARTS = 6;

export function replyParts(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed || DOCUMENT.test(trimmed)) return trimmed ? [trimmed] : [];
  // Paragraphs at blank lines outside code blocks.
  const blocks: string[] = [];
  let current: string[] = [];
  let fenced = false;
  for (const line of trimmed.split("\n")) {
    if (FENCE.test(line)) fenced = !fenced;
    if (!fenced && !line.trim()) {
      if (current.length) blocks.push(current.join("\n"));
      current = [];
    } else current.push(line);
  }
  if (current.length) blocks.push(current.join("\n"));
  const parts: string[] = [];
  for (const block of blocks) {
    const previous = parts.at(-1);
    if (previous !== undefined && (ATTACHED.test(block) || previous.trimEnd().endsWith(":")))
      parts[parts.length - 1] = previous + "\n\n" + block;
    else parts.push(block);
  }
  return parts.length > MAX_PARTS ? [trimmed] : parts;
}
