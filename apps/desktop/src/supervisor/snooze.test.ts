import { describe, expect, it } from "vitest";
import { SNOOZE_CHOICES, snoozeUntil } from "./snooze";

describe("snoozing a Needs you item", () => {
  // A Wednesday afternoon, in the person's own time.
  const wednesday = new Date(2026, 11, 9, 15, 30);
  const local = (iso: string | null) => {
    const at = new Date(iso ?? "");
    return [at.getDay(), at.getDate(), at.getHours(), at.getMinutes()];
  };
  it("comes back in an hour, tomorrow at 9, or the coming Monday at 9", () => {
    expect(new Date(snoozeUntil("hour", wednesday) ?? "").getTime() - wednesday.getTime()).toBe(
      3_600_000,
    );
    expect(local(snoozeUntil("tomorrow", wednesday))).toEqual([4, 10, 9, 0]);
    expect(local(snoozeUntil("monday", wednesday))).toEqual([1, 14, 9, 0]);
  });
  it("on a Monday, next Monday is a week on; on a Sunday, the next day", () => {
    expect(local(snoozeUntil("monday", new Date(2026, 11, 14, 8)))).toEqual([1, 21, 9, 0]);
    expect(local(snoozeUntil("monday", new Date(2026, 11, 13, 20)))).toEqual([1, 14, 9, 0]);
  });
  it("until brought back has no time: its chat changing brings it back", () => {
    expect(snoozeUntil("back", wednesday)).toBeNull();
    expect(SNOOZE_CHOICES.map((choice) => choice.label)).toEqual([
      "In one hour",
      "Tomorrow morning",
      "Next Monday morning",
      "Until I bring it back",
    ]);
  });
});
