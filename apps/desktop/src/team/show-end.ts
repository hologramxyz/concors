/**
 * Scrolls a conversation (or a thread) to `end`, its last line. Its own scroller only:
 * `scrollIntoView` moves whatever is around it too, and a floating chat's surroundings are a row
 * that scrolls sideways, which would jump as a chat opened or a reply came in.
 */
export function showEnd(end: Element | null) {
  let list = end?.parentElement;
  while (list && !/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
  if (list) list.scrollTop = list.scrollHeight;
}
