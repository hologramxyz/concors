import { expect, it } from "vitest";
import { dividerLabel, startsStretch } from "./bubble-time";

const at = (day: number, hour: number, minute: number) =>
  new Date(2026, 11, day, hour, minute).toISOString();
const now = new Date(2026, 11, 14, 18, 0);

it("names a stretch by today, yesterday or the date", () => {
  expect(dividerLabel(at(14, 17, 39), now, "en-US")).toBe("Today 5:39 PM");
  expect(dividerLabel(at(13, 9, 12), now, "en-US")).toBe("Yesterday 9:12 AM");
  expect(dividerLabel(at(12, 0, 5), now, "en-US")).toBe("Sat, Dec 12 at 12:05 AM");
});

it("starts a stretch first, on a new day or after an hour of quiet", () => {
  expect(startsStretch(undefined, at(14, 9, 0))).toBe(true);
  expect(startsStretch(at(14, 9, 0), at(14, 9, 59))).toBe(false);
  expect(startsStretch(at(14, 9, 0), at(14, 10, 0))).toBe(true);
  expect(startsStretch(at(13, 23, 50), at(14, 0, 5))).toBe(true);
});
