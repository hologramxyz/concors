/**
 * A unified diff as rows to draw: hunk headers and lines with their numbers on each side. Pure, so
 * the Changes panel can be tested without Git. It does not highlight syntax or pair changed lines.
 */
export interface DiffLine {
  kind: "hunk" | "context" | "added" | "removed" | "conflict";
  text: string;
  /** Line number before the change; absent for added lines and hunk headers. */
  before?: number;
  /** Line number after the change; absent for removed lines and hunk headers. */
  after?: number;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const CONFLICT = /^(<{7}|={7}|>{7})( |$)/;

export function parseDiff(patch: string): DiffLine[] {
  const lines: DiffLine[] = [];
  let before = 0;
  let after = 0;
  let inHunk = false;
  for (const raw of patch.split("\n")) {
    const hunk = HUNK.exec(raw);
    if (hunk) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      inHunk = true;
      lines.push({ kind: "hunk", text: raw });
      continue;
    }
    // The file header (diff --git, index, ---, +++) says nothing the row above does not.
    if (!inHunk || raw.startsWith("\\")) continue;
    const text = raw.slice(1);
    if (raw.startsWith("+"))
      lines.push({ kind: CONFLICT.test(text) ? "conflict" : "added", text, after: after++ });
    else if (raw.startsWith("-")) lines.push({ kind: "removed", text, before: before++ });
    else if (raw.startsWith(" ") || raw === "")
      lines.push({ kind: "context", text, before: before++, after: after++ });
  }
  // A patch ends with a newline, which is not a line of the file.
  const last = lines.at(-1);
  if (last?.kind === "context" && last.text === "" && patch.endsWith("\n")) lines.pop();
  return lines;
}

/** The line a comment names: its number after the change, or before it for a removed line. */
export function lineNumber(line: DiffLine) {
  return line.after ?? line.before ?? 0;
}

export interface DraftComment {
  id: string;
  path: string;
  line: number;
  /** The line as written, quoted so the agent finds it after the file moves on. */
  quote: string;
  text: string;
}

/** Every draft as one message to the agent, grouped by file in the order the files are listed. */
export function commentsMessage(comments: readonly DraftComment[]) {
  const byPath = new Map<string, DraftComment[]>();
  for (const comment of comments)
    byPath.set(comment.path, [...(byPath.get(comment.path) ?? []), comment]);
  const parts: string[] = [];
  for (const [path, list] of byPath)
    for (const comment of list.toSorted((a, b) => a.line - b.line))
      parts.push(
        `${path} line ${comment.line}\n> ${comment.quote.trim() || "(empty line)"}\n${comment.text.trim()}`,
      );
  return `Comments on the changes:\n\n${parts.join("\n\n")}`;
}
