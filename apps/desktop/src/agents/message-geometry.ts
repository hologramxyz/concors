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
