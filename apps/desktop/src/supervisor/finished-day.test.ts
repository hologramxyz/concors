import { describe, expect, it } from "vitest";
import { finishedDay } from "./finished-day";

describe("finishedDay", () => {
  const now = new Date(2026, 11, 9, 15, 0).getTime();
  it("says Today and Yesterday by the calendar day", () => {
    expect(finishedDay(new Date(2026, 11, 9, 0, 5).toISOString(), now)).toBe("Today");
    expect(finishedDay(new Date(2026, 11, 8, 23, 50).toISOString(), now)).toBe("Yesterday");
  });
  it("names an older day by its date", () => {
    expect(finishedDay(new Date(2026, 11, 2, 9, 0).toISOString(), now)).toMatch(/2/);
    expect(finishedDay(new Date(2026, 11, 2, 9, 0).toISOString(), now)).not.toBe("Yesterday");
  });
  it("says nothing for a value that is no date", () => {
    expect(finishedDay("not a date", now)).toBe("");
  });
});
