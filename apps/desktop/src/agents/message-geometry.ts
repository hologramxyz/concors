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

/** Where a message stood in the chat's viewport, and the size it had there. */
export interface RowOffset {
  id: string;
  top: number;
  width: number;
  height: number;
}

/** Where a remembered message's top belongs now. A message read partway down that was rewrapped
 * to another width keeps the same share of itself above the fold, so the line being read stays
 * put and not just the message's top. A message that only grew (a reply still being written)
 * keeps its top: what was added is below the reader. */
export function heldTop(saved: RowOffset, now: Pick<DOMRect, "width" | "height">) {
  if (saved.top >= 0 || !saved.height || Math.abs(now.width - saved.width) < 1) return saved.top;
  return (saved.top * now.height) / saved.height;
}
