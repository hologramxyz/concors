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
