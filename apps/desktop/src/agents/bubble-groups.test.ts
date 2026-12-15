import { describe, expect, test } from "vitest";
import { bubbleSpots, foldKey } from "./bubble-groups";
import type { TimelineEntry } from "./thinking";

const at = (minutes: number) => new Date(Date.UTC(2026, 5, 10, 12, minutes)).toISOString();
const row = (
  id: string,
  kind: TimelineEntry["kind"],
  turnId: string,
  minutes: number,
  more: Partial<TimelineEntry> = {},
): TimelineEntry => ({
  id,
  kind,
  turnId,
  sessionId: "s",
  position: 0,
  revision: 0,
  title: "",
  text: id,
  detail: "",
  status: "completed",
  createdAt: at(minutes),
  ...more,
});
const none = new Set<string>();

describe("bubble groups", () => {
  test("a question and its answer are two groups under one divider", () => {
    const spots = bubbleSpots([row("q", "user", "t1", 0), row("a", "assistant", "t1", 1)], none);
    expect(spots.get("q")).toEqual({ first: true, last: true, divider: at(0), opens: true });
    expect(spots.get("a")).toEqual({ first: true, last: true });
  });

  test("a turn's fold and replies are one group, with the avatar at its last bubble", () => {
    const step = row("s1", "tool", "t1", 1, { quiet: true });
    const fold = row("s1", "tool", "t1", 1, {
      activity: [
        step,
        row("a1", "assistant", "t1", 2),
        row("s2", "tool", "t1", 3, { quiet: true }),
      ],
    });
    const spots = bubbleSpots(
      [row("q", "user", "t1", 0), fold, row("a2", "assistant", "t1", 20)],
      none,
    );
    expect(spots.get(foldKey("s1"))).toEqual({ first: true, last: false });
    expect(spots.get("a1")).toEqual({ first: false, last: false });
    expect(spots.get("a2")).toEqual({ first: false, last: true });
    // Steps are inside the fold, not in the column.
    expect(spots.has("s1")).toBe(false);
    expect(spots.has("s2")).toBe(false);
  });

  test("an hour of quiet starts a stretch, but not inside one answer", () => {
    const spots = bubbleSpots(
      [
        row("q", "user", "t1", 0),
        row("a", "assistant", "t1", 70),
        row("b", "assistant", "t1", 140),
        row("q2", "user", "t2", 210),
      ],
      none,
    );
    expect(spots.get("b")?.divider).toBeUndefined();
    expect(spots.get("q2")).toEqual({ first: true, last: true, divider: at(210), opens: false });
  });

  test("messages of one side group within five minutes, and hidden rows do not count", () => {
    const spots = bubbleSpots(
      [
        row("q1", "user", "t1", 0),
        row("end", "system", "t1", 1),
        row("q2", "user", "t2", 2),
        row("q3", "user", "t3", 9),
      ],
      new Set(["end"]),
    );
    expect(spots.get("q1")?.last).toBe(false);
    expect(spots.get("q2")).toEqual({ first: false, last: true });
    expect(spots.get("q3")).toEqual({ first: true, last: true });
  });
});
