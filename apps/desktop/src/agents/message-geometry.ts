/** Rows are in reading order. Find the first edge below a line without measuring
 * every message between the start of the transcript and the viewport. */
export function firstBelow(rows: NodeListOf<HTMLElement>, line: number, edge: "top" | "bottom") {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (rows[mid]!.getBoundingClientRect()[edge] > line) high = mid;
    else low = mid + 1;
  }
  return low;
}
