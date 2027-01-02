/** Rows are in reading order. Find the first edge below a line without measuring
 * every message between the start of the transcript and the viewport. */
export function firstBelow(
  rows: ArrayLike<{ getBoundingClientRect(): Pick<DOMRect, "top" | "bottom"> }>,
  line: number,
  edge: "top" | "bottom",
) {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    const row = rows[mid];
    if (row && row.getBoundingClientRect()[edge] > line) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** Where something stood in the chat's viewport, and the size it had there. */
export interface Placed {
  top: number;
  width: number;
  height: number;
  /** The height of one line of its text, when that is known. */
  line: number;
}

/** Where a message stood, and the part of it the top of the viewport cut through: a paragraph,
 * list item or code block, found again by its place among the message's elements. */
export interface RowOffset {
  id: string;
  top: number;
  block: (Placed & { path: number[]; until: number | undefined }) | undefined;
}

/** The deepest block of a message that a line cuts through, as child indexes from the message.
 * A long reply is held by the paragraph being read: its top says nothing about it once the
 * paragraphs between rewrap, and code between them does not rewrap at all. */
export function blockAcross(row: Element, line: number, depth = 8) {
  const path: number[] = [];
  let block = row;
  let until: number | undefined;
  while (path.length < depth && block.getBoundingClientRect().top < line) {
    const index = firstBelow(block.children, line, "bottom");
    const child = block.children[index];
    const rect = child?.getBoundingClientRect();
    if (!child || !rect?.height) break;
    // The line is in the block's own text, above a list nested in it: that text is the place.
    if (rect.top >= line && hasText(block)) {
      until = index;
      break;
    }
    const { display, position, overflowY, maxHeight } = getComputedStyle(child);
    // Text runs move sideways when their paragraph rewraps, and a code block's header sticks to
    // the top of the chat: neither is a place in the message. What holds them is.
    if (display.startsWith("inline") || (position !== "static" && position !== "relative")) break;
    path.push(index);
    block = child;
    // What scrolls by itself (a tool's output) moves its lines without the chat moving, and so
    // does what will once a narrower pane makes it taller than it is allowed to be. A table that
    // only scrolls sideways reports the same overflow, and never does.
    const scrolls = overflowY === "auto" || overflowY === "scroll";
    if (scrolls && (maxHeight !== "none" || child.scrollHeight > child.clientHeight + 1)) break;
  }
  return path.length ? { path, block, until } : undefined;
}

/** A block's place, measured down to the child its own text ends at, when it has one. */
export function placeOf(block: Element, until: number | undefined): Placed {
  const rect = block.getBoundingClientRect();
  const end = until === undefined ? undefined : block.children[until]?.getBoundingClientRect().top;
  return {
    top: rect.top,
    width: rect.width,
    height: (end ?? rect.bottom) - rect.top,
    line: Number.parseFloat(getComputedStyle(block).lineHeight) || 0,
  };
}

function hasText(block: Element) {
  for (const node of block.childNodes)
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return true;
  return false;
}

export function blockAt(row: Element, path: number[]) {
  let block: Element | undefined = row;
  for (const index of path) block = block?.children[index];
  return block;
}

/** Where a remembered block's top belongs now. One cut by the top of the viewport and rewrapped
 * to another width keeps the same share of itself above the fold, so the line being read stays
 * put. Its last line is not part of that share: cut there, it stays cut there, however many
 * lines the text before it became. One that only grew (a reply still being written) keeps its
 * top: what was added is below the reader. */
export function heldTop(saved: Placed, now: Pick<DOMRect, "width" | "height">) {
  if (saved.top >= 0 || !saved.height || Math.abs(now.width - saved.width) < 1) return saved.top;
  const last = saved.line < saved.height && saved.line < now.height ? saved.line : 0;
  const below = saved.height + saved.top;
  if (below <= last) return below - now.height;
  return (saved.top * (now.height - last)) / (saved.height - last);
}
