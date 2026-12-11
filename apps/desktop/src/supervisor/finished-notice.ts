import { SUPERVISOR_FINISHED_TITLE, type AgentItem } from "@concors/protocol";
import { answeredNotice } from "./answered-notice";
import { pausedNotice } from "./paused-notice";

/**
 * Supervisor's note that a chat it watches has ended its turn: one sentence naming the chat and
 * how the turn ended, then the agent's last reply, the chat's error, or the daemon's sentence that
 * no reply was saved. The chat draws it as one row with the reply under it. It is read by its
 * title, its ID and the daemon's fixed wording, and anything not in that shape is drawn as the
 * daemon wrote it.
 */
export const FINISHED_TITLE = "Agent result";

/** `supervisor-watch:<supervisor>:<session>:<turn>:<status>`, as the daemon names it. */
const NOTICE_ID = /^supervisor-watch:[^:]+:([^:]+):.+:(done|failed|interrupted)$/;

const REPLY_LABEL = "Agent’s reply:";
const CUT_NOTE = "Read the original chat for the full reply.";
const NO_REPLY = "No final text reply was saved. Open the chat for its tool output.";

export type FinishedState = "done" | "failed" | "interrupted";

export interface FinishedNotice {
  sessionId: string;
  state: FinishedState;
  /** The agent's last reply, or the chat's error when it saved none; null when neither. */
  quote: string | null;
  /** The daemon cut the reply short; the chat holds the rest. */
  cut: boolean;
  /** The quote is the chat's error, not a reply. */
  error?: boolean;
  /** A failure the person tried again: the row shrinks to one line saying so. */
  retried?: boolean;
}

/** The daemon's last line on a failure that was tried again. */
const RETRIED = "\n\nRetried.";

/** The daemon's word for each ending: "finished" for a done turn, else the status itself. */
const outcome = (state: FinishedState) => (state === "done" ? "finished" : state);

/** A Markdown quote's text, or null when a line is not quoted or nothing is in it. */
function unquote(text: string): string | null {
  const lines = text.split("\n");
  if (!lines.every((line) => line.startsWith(">"))) return null;
  const quoted = lines.map((line) => line.replace(/^> ?/, "")).join("\n");
  return quoted.trim() ? quoted : null;
}

export function finishedNotice(
  item: Pick<AgentItem, "kind" | "title" | "id" | "text" | "origin">,
): FinishedNotice | null {
  if (item.kind !== "system" || !item.origin || item.title !== FINISHED_TITLE) return null;
  const match = NOTICE_ID.exec(item.id);
  if (!match) return null;
  const [, sessionId = "", state] = match as unknown as [string, string, FinishedState];
  const gap = item.text.indexOf("\n\n");
  if (gap < 0) return null;
  // "**Workspace / [Chat](concors://session/<id>)** finished."
  const sentence = item.text.slice(0, gap);
  if (!sentence.includes(`(concors://session/${sessionId})**`)) return null;
  if (!sentence.endsWith(`** ${outcome(state)}.`)) return null;
  const retried = state === "failed" && item.text.endsWith(RETRIED);
  const body = item.text.slice(gap + 2, retried ? -RETRIED.length : undefined);
  if (retried) {
    const notice = finishedBody(sessionId, state, body);
    return notice && { ...notice, retried: true };
  }
  return finishedBody(sessionId, state, body);
}

function finishedBody(
  sessionId: string,
  state: FinishedState,
  body: string,
): FinishedNotice | null {
  if (body === NO_REPLY) return { sessionId, state, quote: null, cut: false };
  if (body.startsWith(`${REPLY_LABEL}\n\n`)) {
    let reply = body.slice(REPLY_LABEL.length + 2);
    const cut = reply.endsWith(`\n\n${CUT_NOTE}`);
    if (cut) reply = reply.slice(0, -(CUT_NOTE.length + 2));
    const quote = unquote(reply);
    return quote === null ? null : { sessionId, state, quote, cut };
  }
  // The chat's error, quoted with no label.
  const quote = unquote(body);
  return quote === null ? null : { sessionId, state, quote, cut: false, error: true };
}

/** A bot's note that a request it handed another bot has ended. */
export const HANDOFF_RESULT_TITLE = "Bot result";

/** One bot asking another, as the original Supervisor's chat shows it. */
export const HANDOFF_ROW_TITLE = "Bot hand-off";

/**
 * A hand-off between bots, as a row or a result. There is one Supervisor in the app, so these are
 * never shown, though the daemon may still keep them.
 */
export const isHandoff = (item: Pick<AgentItem, "kind" | "title" | "id">) =>
  item.kind === "system" &&
  (item.title === HANDOFF_ROW_TITLE ||
    item.title === HANDOFF_RESULT_TITLE ||
    /^supervisor-handoff(-row)?:/.test(item.id));

/** The chat a Supervisor's watch notice is about, by its ID: `supervisor-watch:<sup>:<session>:…`. */
export const noticeSession = (item: Pick<AgentItem, "id">) =>
  /^supervisor-watch:[^:]+:([^:]+):/.exec(item.id)?.[1] ?? null;

/** The word that ends the row: "Finished", "Failed", or "Stopped" as a stopped step reads. */
export function finishedWord(state: FinishedState): string {
  return state === "done" ? "Finished" : state === "failed" ? "Failed" : "Stopped";
}

/**
 * Marks each turn-ended notice that the same chat posts another after, anywhere later in the chat,
 * so only a chat's most recent result can ask for a person. Every notice stays in place.
 */
export function finishedRuns<T extends AgentItem & { finishedLater?: true }>(
  view: readonly T[],
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const entry of [...view].reverse()) {
    const chat = finishedNotice(entry)?.sessionId;
    if (chat && seen.has(chat)) out.push({ ...entry, finishedLater: true as const });
    else {
      if (chat) seen.add(chat);
      out.push(entry);
    }
  }
  return out.reverse();
}

/** A run of this many result rows shows only its latest; two stay as they are. */
export const FOLD_FROM = 3;

/** The Supervisor's own chat folds a run of this many update rows; a single one shows as is. */
export const NOTICE_FOLD_FROM = 2;

/** "8 earlier results", "1 earlier result". */
export const earlierResults = (count: number) =>
  `${count} earlier ${count === 1 ? "result" : "results"}`;

/** The chat a result row is about: an ended turn's, a paused queue's or an answered request's. */
const resultChat = (entry: AgentItem) =>
  finishedNotice(entry)?.sessionId ??
  pausedNotice(entry)?.sessionId ??
  answeredNotice(entry)?.sessionId;

/** "design 2, Note 3": the chats a fold's rows are about, each name once, in order of appearance. */
export function earlierChats(
  rows: readonly AgentItem[],
  nameOf: (sessionId: string) => string | undefined,
): string {
  const names = rows.map((row) => nameOf(resultChat(row) ?? "")).filter(Boolean);
  return [...new Set(names)].join(", ");
}

/**
 * Folds each run of `FOLD_FROM` or more result rows, from any chats, with nothing between them, to
 * its latest row and, just above it, one entry holding the rows before it, keyed by the run's
 * first. A finished or stopped turn folds, and so does a paused queue's quiet row; `needsReview`
 * says whether a chat's queue is still paused with something in it, which its most recent paused
 * notice asks the person to review, so that one never folds. An answered request folds too, but a
 * run of nothing else is left to `answeredRuns`, which comes after this and counts them by kind.
 * Anything waiting on the person, a failed turn, a message, or a notice whose chat cannot be named
 * ends a run. Nothing is dropped: the rows are only drawn folded, and seen state never reads them.
 */
export function finishedFolds<T extends AgentItem & { earlierResults?: T[]; pausedLater?: true }>(
  view: readonly T[],
  known: (sessionId: string) => boolean,
  needsReview: (sessionId: string) => boolean,
): T[] {
  const folds = (entry: T) => {
    const chat = resultChat(entry);
    if (!chat || !known(chat)) return false;
    const finished = finishedNotice(entry);
    if (finished) return finished.state !== "failed";
    if (answeredNotice(entry)) return true;
    return !!entry.pausedLater || !needsReview(chat);
  };
  const out: T[] = [];
  let run: T[] = [];
  const flush = () => {
    const latest = run.at(-1);
    const earlier = run.slice(0, -1);
    const [first] = earlier;
    if (latest && first && run.length >= FOLD_FROM && !run.every(answeredNotice))
      out.push({ ...first, earlierResults: earlier } as T, latest);
    else out.push(...run);
    run = [];
  };
  for (const entry of view) {
    if (folds(entry)) run.push(entry);
    else {
      flush();
      out.push(entry);
    }
  }
  flush();
  return out;
}

/**
 * The Supervisor gives answers, not a raw feed: every run of two or more of its per-chat update rows
 * (waiting, finished, stopped, declined, answered), its latest among them, sits in one "N earlier
 * results" fold, keyed by the run's first, which opens to the rows themselves. A single row is its
 * own line, marked `lone`: drawn as it would be in a fold, only not hidden, since a fold of one hides
 * nothing. What waits is reached through its
 * answers' cards, the reply box's suggestion, or Overview.
 */
export function noticeFolds<T extends AgentItem & { earlierResults?: T[]; lone?: true }>(
  view: readonly T[],
): T[] {
  const out: T[] = [];
  let run: T[] = [];
  const flush = () => {
    const [first] = run;
    if (first && run.length >= NOTICE_FOLD_FROM) out.push({ ...first, earlierResults: run } as T);
    else if (first) out.push({ ...first, lone: true } as T);
    run = [];
  };
  for (const entry of view) {
    if (entry.kind === "system" && noticeSession(entry)) run.push(entry);
    else {
      flush();
      out.push(entry);
    }
  }
  flush();
  return out;
}

/** A Markdown image, `![alt](source "title")`, which a quoted reply can only name, never show. */
const IMAGE = /!\[(?:[^\]\\]|\\.)*\]\((?:<[^>]*>|[^()\s]*)(?:\s+(?:"[^"]*"|'[^']*'))?\)/g;

/**
 * A quoted reply without its images, and how many it had. The images stay in the chat they came
 * from, which the notice's row links to; the quote says how many there are instead of showing each
 * as missing. Images in a code block are text, and stay.
 */
export function quoteImages(quote: string): { text: string; images: number } {
  let images = 0;
  let fence: string | null = null;
  const lines: string[] = [];
  for (const line of quote.split("\n")) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence)) fence = null;
      lines.push(line);
      continue;
    }
    if (marker) {
      fence = marker;
      lines.push(line);
      continue;
    }
    let found = 0;
    const marked = line.replace(IMAGE, () => {
      found++;
      return HOLE;
    });
    if (!found) {
      lines.push(line);
      continue;
    }
    images += found;
    const kept = withoutHoles(marked);
    // A line that held only images goes with them, rather than leaving a gap.
    if (kept) lines.push(kept);
  }
  return { text: lines.join("\n").replace(/^\n+|\n+$/g, ""), images };
}

/** Where an image stood in a line, until the line is tidied. */
const HOLE = "\u0000";
/** Words that only join or point at what was beside them: "And", "see", "here is". */
const CONNECTING = new Set(
  "a an and also as at below above but for here in is it its of on or plus see so the then there this these to with".split(
    " ",
  ),
);

/**
 * A line with its images taken out and no stray fragment left: a sentence that held an image and
 * has only connecting words and punctuation without it ("And ![x](x.png).") goes, and so do the
 * doubled spaces and the space before a full stop that its removal left. All other words stay.
 */
function withoutHoles(line: string): string {
  const indent = /^\s*/.exec(line)?.[0] ?? "";
  const sentences = line.slice(indent.length).split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((sentence) => {
    if (!sentence.includes(HOLE)) return true;
    const words =
      sentence
        .split(HOLE)
        .join(" ")
        .toLowerCase()
        .match(/[\p{L}\p{N}']+/gu) ?? [];
    return words.some((word) => !CONNECTING.has(word));
  });
  const text = kept
    .join(" ")
    .split(HOLE)
    .join("")
    .replace(/ {2,}/g, " ")
    .replace(/ +([.,;:!?])/g, "$1")
    .trim();
  return text ? indent + text : "";
}

/** "1 image in the chat", "3 images in the chat". */
export function imagesLine(images: number): string {
  return `${images} ${images === 1 ? "image" : "images"} in the chat`;
}

/**
 * A quoted reply as one paragraph of its lines, for a row folded to two lines: each line as the
 * agent wrote it, without the blocks around it. A heading, list item or quote keeps its words, a
 * numbered item its number; a code block's lines read as inline code and a table's rows as their
 * cells; rules and blank lines go. Links, emphasis and inline code keep their inline look.
 */
export function quotePreview(quote: string): string {
  const lines: string[] = [];
  let fence: string | null = null;
  for (const line of quote.split("\n")) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence)) fence = null;
      else if (line.trim()) lines.push(inlineCode(line.trim()));
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    let text = line.trim().replace(/^(>\s?)+/, "");
    // Rules, a setext heading's underline and a table's alignment row carry no words.
    if (
      !text ||
      /^([-*_=]\s*){3,}$/.test(text) ||
      /^\|?(\s*:?-+:?\s*\|)+\s*:?-*:?\s*\|?$/.test(text)
    )
      continue;
    text = text
      .replace(/^#{1,6}\s+/, "")
      .replace(/\s+#+$/, "")
      .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
      .replace(/^(\d+)([.)])\s+/, "$1\\$2 ");
    if (text.startsWith("|"))
      text = text
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim())
        .join(" | ");
    // Nothing left to open a block of its own when the lines are joined.
    lines.push(text.replace(/^([<#>=+-])/, "\\$1"));
  }
  return lines.join("  \n");
}

/** A line of code as inline code, fenced past any run of backticks in it. */
function inlineCode(code: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const ticks = "`".repeat(longest + 1);
  const pad = code.startsWith("`") || code.endsWith("`") ? " " : "";
  return `${ticks}${pad}${code}${pad}${ticks}`;
}

/**
 * How many characters to take off the end of the text a clamp cuts, so its "…" follows a word, not
 * a stop: trailing full stops, commas, colons, semicolons and spaces go; "?" and "!" stay.
 */
export function ellipsisTrim(text: string): number {
  return /[.,:;\s]*$/.exec(text)?.[0].length ?? 0;
}

/** The last character a clamp to `count` lines shows in `element`, as its text node and the offset after it. */
function clampEnd(element: HTMLElement, count: number) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let lines = 0;
  let bottom = -Infinity;
  let end: { node: Text; offset: number } | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    for (let offset = 0; offset < text.length; offset++) {
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      const rect = range.getClientRects()[0];
      if (!rect?.width) continue;
      // A glyph below everything on the line so far starts the next line.
      if (rect.top >= bottom) {
        if (++lines > count) return end;
        bottom = rect.bottom;
      } else bottom = Math.max(bottom, rect.bottom);
      end = { node: text, offset: offset + 1 };
    }
  }
  return end;
}

/**
 * Takes the stops a clamp to `count` lines would leave before its "…" (see `ellipsisTrim`) out of
 * the shown text, so a cut sentence never reads "phones.…". Left alone if taking them out lets more
 * of the text up onto the last line. Returns what puts them back, unless React has since rewritten
 * the text.
 */
export function trimClampEnd(element: HTMLElement, count = 2): (() => void) | null {
  const end = clampEnd(element, count);
  if (!end) return null;
  const { node, offset } = end;
  const original = node.data;
  const drop = ellipsisTrim(original.slice(0, offset));
  if (!drop) return null;
  const trimmed = original.slice(0, offset - drop) + original.slice(offset);
  node.data = trimmed;
  const after = clampEnd(element, count);
  const restore = () => {
    if (node.data === trimmed) node.data = original;
  };
  if (after?.node !== node || after.offset !== offset - drop) {
    restore();
    return null;
  }
  return restore;
}

/**
 * The chats a Supervisor finished sentence names: "Game QA finished: the tests pass." names Game QA;
 * "Game QA and HUD polish finished." both; "Game QA finished: the tests pass. Release editor
 * finished with no changes." both. "A, B and 2 more finished." names only A and B.
 */
export function finishedSentenceChats(text: string): string[] {
  return text
    .split(/(?<=\.)\s+/)
    .flatMap((sentence) => {
      const end = sentence.indexOf(" finished");
      return end < 0 ? [] : sentence.slice(0, end).split(/, | and /);
    })
    .filter((name) => name && !/^\d+ more$/.test(name));
}

/**
 * In the Supervisor's own chat, a lone finished row says no more than the finished sentence that
 * follows it for the same chat ("HUD polish finished with no changes."): that row is left out. One
 * the sentence does not name, a failed or stopped turn's, and every row in a fold of two or more
 * stay. `nameOf` gives a chat's name as the Supervisor says it.
 */
export function withoutCoveredFinishes<T extends AgentItem & { lone?: true }>(
  view: readonly T[],
  nameOf: (sessionId: string) => string | undefined,
): T[] {
  return view.filter((entry, index) => {
    if (!entry.lone) return true;
    const notice = finishedNotice(entry);
    const name = notice?.state === "done" ? nameOf(notice.sessionId) : undefined;
    if (!notice || !name) return true;
    for (const later of view.slice(index + 1)) {
      if (
        later.kind === "system" &&
        later.title === SUPERVISOR_FINISHED_TITLE &&
        finishedSentenceChats(later.text).includes(name)
      )
        return false;
      // It finished again before any sentence named it: this row is the only word on that turn.
      if (finishedNotice(later)?.sessionId === notice.sessionId) return true;
    }
    return true;
  });
}
