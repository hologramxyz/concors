/**
 * The Supervisor's message once "Ask Supervisor" mentions a chat in it: what was drafted stays,
 * then the chat's `@Name` (its reference is only sent while the name is in the text), unless the
 * draft already names it, then the words quoted from it as a Markdown quote. A mention alone is
 * followed by a space, a quote by a blank line, so the person goes on typing after it.
 */
export function askDraft(draft: string, label: string, quote?: string): string {
  const before = draft.trimEnd();
  const mention = before.includes(`@${label}`) ? "" : `@${label}`;
  const quoted = (quote ?? "")
    .trim()
    .split("\n")
    .map((line) => (line.trim() ? `> ${line.trimEnd()}` : ">"))
    .join("\n");
  // Nothing to add: the draft already names the chat, and nothing was quoted.
  if (!mention && !quote?.trim()) return draft;
  const parts = [before, mention, quote?.trim() ? quoted : ""].filter(Boolean);
  return parts.join("\n\n") + (quote?.trim() ? "\n\n" : " ");
}
