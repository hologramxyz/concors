/**
 * A reply is drawn while it is still being written, and a link reads as raw brackets until its last
 * character is there. This is the text to draw meanwhile: the link that has begun and not ended
 * shows only its label. Only what is drawn changes, never the reply itself, and only at its end, so
 * a finished reply must not pass through here. Code and brackets that cannot begin a link are left
 * as they are; an image still arriving is held back, since its label is not part of the sentence.
 */

/** A label longer than this is a bracket someone left open, not a link on its way. */
const LONGEST_LABEL = 120;

/** Where the last paragraph starts, or null when the text ends inside a code fence. */
function lastParagraph(text: string): number | null {
  let fence: string | null = null;
  let start = 0;
  let at = 0;
  for (const line of text.split("\n")) {
    const next = at + line.length + 1;
    const mark = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/.exec(line);
    const run = mark?.[1];
    if (fence !== null) {
      if (run?.startsWith(fence) && !mark?.[2]?.trim()) {
        fence = null;
        start = next;
      }
    } else if (run && !(run.startsWith("`") && mark?.[2]?.includes("`"))) fence = run;
    else if (!line.trim()) start = next;
    at = next;
  }
  return fence === null ? Math.min(start, text.length) : null;
}

/** Where the address in `text` from `at` (after its opening parenthesis) ends: the index after its
 * closing one, "unfinished" when the text stops first, or null when it is no address at all. */
function addressEnd(text: string, at: number): number | "unfinished" | null {
  const rest = text.slice(at);
  const whole =
    /^\s*(?:<[^<>\n]*>|(?:\\.|[^\s()\\<]|\((?:\\.|[^\s()\\])*\))*)(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?\s*\)/.exec(
      rest,
    );
  if (whole) return at + whole[0].length;
  const begun =
    /^\s*(?:<[^<>\n]*>?|(?:\\.|[^\s()\\<]|\((?:\\.|[^\s()\\])*\))*(?:\((?:\\.|[^\s()\\])*)?\\?)(?:\s+(?:"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)?\\?)?\s*$/.test(
      rest,
    );
  return begun ? "unfinished" : null;
}

/** Whether the bracket at `at` can begin a link before its address has said so. */
function mayBeginLink(text: string, at: number, label: string) {
  if (label.length > LONGEST_LABEL || label.startsWith("^")) return false;
  // `list[0` is an index, not a link.
  if (/[\p{L}\p{N}_)\]]/u.test(text[at - 1] ?? "")) return false;
  // The box of a task in a list.
  const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
  return !(/^[ \t>]*(?:[-*+]|\d+[.)])[ \t]+$/.test(line) && /^[ xX]?$/.test(label));
}

export function withoutUnfinishedLink(text: string): string {
  const start = lastParagraph(text);
  if (start === null) return text;
  const open: { at: number; image: boolean }[] = [];
  const cut = ({ at, image }: { at: number; image: boolean }, labelEnd: number) =>
    image ? text.slice(0, at - 1) : text.slice(0, at) + text.slice(at + 1, labelEnd);
  let at = start;
  while (at < text.length) {
    const char = text[at];
    if (char === "\\") at += 2;
    else if (char === "`") {
      const run = /^`+/.exec(text.slice(at))?.[0] ?? "`";
      let end = at + run.length;
      // Closed only by a run of the same length.
      for (;;) {
        end = text.indexOf("`", end);
        if (end < 0) break;
        const closing = /^`+/.exec(text.slice(end))?.[0].length ?? 1;
        end += closing;
        if (closing === run.length) break;
      }
      if (end < 0) break;
      at = end;
    } else if (char === "[") {
      open.push({ at, image: text[at - 1] === "!" && text[at - 2] !== "\\" });
      at++;
    } else if (char === "]") {
      const link = open.pop();
      at++;
      if (!link) continue;
      if (at === text.length) {
        if (mayBeginLink(text, link.at, text.slice(link.at + 1, at - 1))) return cut(link, at - 1);
      } else if (text[at] === "(") {
        const end = addressEnd(text, at + 1);
        if (end === "unfinished") return cut(link, at - 1);
        if (end !== null) at = end;
      }
    } else at++;
  }
  const link = open.at(-1);
  if (!link || !mayBeginLink(text, link.at, text.slice(link.at + 1))) return text;
  return cut(link, text.length);
}
