/**
 * What a bot sent into a coding chat, as the people reading the chat see it.
 *
 * The server wraps the host's note in lines for the coding agent: who it is from, what kind of
 * step it is, and the rule against outside actions. The agent needs all of them every time, but
 * the host wrote only the note, so the chat shows the bot's name and the note. This reads the
 * shape the server gives it (concors-server jobs.ts: jobInstruction), not its wording.
 */
const from = /^From @(\S+), at the host’s request\./;

export function botInstruction(text: string): { bot: string; note: string } | null {
  const lines = text.split("\n");
  const bot = from.exec(lines[0] ?? "")?.[1];
  // Fewer lines is not an instruction the server built: show it whole.
  if (!bot || lines.length < 4) return null;
  return { bot, note: lines.slice(2, -1).join("\n") };
}

const kinds = [
  "Work only on the requested changes and tests. ",
  "Review only. Report whether the done condition is met. ",
  "Review only. Report whether the work is finished and checked. ",
];
const rule = " Do not merge, deploy, publish";

/**
 * The same for the one-line preview of a message, where the machine has already joined the lines
 * and cut the text short, so only the server's own sentences mark where the note starts and ends.
 * A preview cut before the note says who sent it.
 */
export function botPreview(preview: string): string {
  const bot = from.exec(preview)?.[1];
  if (!bot) return preview;
  const kind = kinds.find((k) => preview.includes(k));
  if (!kind) return "From @" + bot;
  const note = preview.slice(preview.indexOf(kind) + kind.length);
  let end = note.lastIndexOf(rule);
  // The cut can land inside the rule, leaving its first words.
  for (let n = rule.length - 1; end < 0 && n > 3; n--)
    if (note.endsWith(rule.slice(0, n))) end = note.length - n;
  return (end < 0 ? note : note.slice(0, end)).trim() || "From @" + bot;
}
