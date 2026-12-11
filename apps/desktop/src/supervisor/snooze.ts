/** How long a dismissed Needs you item stays away. */
export type SnoozeChoice = "hour" | "tomorrow" | "monday" | "back";

/** The snooze menu's choices, in its order, with what the toast then says. */
export const SNOOZE_CHOICES: readonly { choice: SnoozeChoice; label: string; said: string }[] = [
  { choice: "hour", label: "In one hour", said: "Snoozed for an hour" },
  { choice: "tomorrow", label: "Tomorrow morning", said: "Snoozed until tomorrow morning" },
  { choice: "monday", label: "Next Monday morning", said: "Snoozed until Monday morning" },
  { choice: "back", label: "Until I bring it back", said: "Dismissed" },
];

/** A morning, in the person's own time: 9 o'clock. */
const MORNING_HOUR = 9;

/**
 * When a snoozed item comes back, as an ISO time; null for "Until I bring it back", which comes
 * back when its chat changes. "Next Monday morning" is the coming Monday, a week on from a Monday.
 */
export function snoozeUntil(choice: SnoozeChoice, now: Date): string | null {
  if (choice === "back") return null;
  if (choice === "hour") return new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const day = new Date(now);
  day.setHours(MORNING_HOUR, 0, 0, 0);
  const ahead = choice === "tomorrow" ? 1 : (8 - now.getDay()) % 7 || 7;
  day.setDate(day.getDate() + ahead);
  return day.toISOString();
}
