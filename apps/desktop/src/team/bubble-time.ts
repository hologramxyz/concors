/**
 * Times in a bot conversation (bubble chat). Bubbles carry no time row; a centred divider names the
 * moment a new stretch starts, and a message's own time shows in its toolbar.
 */

/** A new stretch starts at the first message, on a new day, or after an hour or more of quiet. */
export function startsStretch(previous: string | undefined, at: string) {
  if (!previous) return true;
  const before = new Date(previous);
  const now = new Date(at);
  return (
    before.toDateString() !== now.toDateString() || now.getTime() - before.getTime() >= 3_600_000
  );
}

/** "5:39 PM". */
export function bubbleTime(at: string, locale?: string) {
  return new Date(at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
}

/** "Today 5:39 PM", "Yesterday 9:12 AM", "Sat, Dec 12 at 12:05 AM". */
export function dividerLabel(at: string, now = new Date(), locale?: string) {
  const date = new Date(at);
  const time = bubbleTime(at, locale);
  if (date.toDateString() === now.toDateString()) return `Today ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
  const day = date.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
  return `${day} at ${time}`;
}
