import { describe, expect, it } from "vitest";
import { SUPERVISOR_FINISHED_TITLE } from "@concors/protocol";
import { bubbleKind, bubblePlaces, bubbleRows, type BubbleRow } from "./bubbles";
import type { TimelineEntry } from "./thinking";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 11, 10, minute)).toISOString();
const row = (id: string, kind: BubbleRow["kind"], minute = 0): BubbleRow => ({
  id,
  kind,
  at: at(minute),
});
const entry = (fields: Partial<TimelineEntry>) =>
  ({
    id: "x",
    turnId: "t",
    kind: "assistant",
    text: "Hi",
    createdAt: at(0),
    ...fields,
  }) as TimelineEntry;

describe("bubbleKind", () => {
  it("bubbles the Supervisor's replies and updates, and leaves folds and steps quiet", () => {
    expect(bubbleKind(entry({ kind: "user" }))).toBe("user");
    expect(bubbleKind(entry({ kind: "assistant" }))).toBe("bubble");
    expect(bubbleKind(entry({ kind: "assistant", text: " " }))).toBe("quiet");
    const origin = { supervisorId: "s", deliveryId: "d" };
    expect(bubbleKind(entry({ kind: "system", origin, title: SUPERVISOR_FINISHED_TITLE }))).toBe(
      "bubble",
    );
    // A chat's raw update row, shown on its own when there is just one, is a quiet line.
    expect(bubbleKind(entry({ kind: "system", origin, title: "Agent result" }))).toBe("quiet");
    expect(bubbleKind(entry({ kind: "system" }))).toBe("quiet");
    expect(bubbleKind(entry({ kind: "system", earlierResults: [] }))).toBe("quiet");
    expect(bubbleKind(entry({ kind: "tool" }))).toBe("quiet");
  });

  it("opens a turn's activity into its rows and skips hidden ones", () => {
    const view = [
      entry({ id: "u", kind: "user" }),
      entry({ id: "turn", activity: [entry({ id: "a" }), entry({ id: "b" })] }),
    ];
    expect(bubbleRows(view, new Set(["b"])).map((r) => r.id)).toEqual(["u", "a"]);
  });
});

describe("bubblePlaces", () => {
  it("groups the Supervisor's messages between the person's, across quiet rows", () => {
    const places = bubblePlaces([
      row("ask", "user"),
      row("reply", "bubble"),
      row("fold", "quiet"),
      row("needs", "bubble", 1),
      row("answer", "user", 2),
      row("finished", "bubble", 3),
    ]);
    expect(places.get("reply")).toEqual({
      first: true,
      last: false,
      close: false,
      at: at(0),
      named: true,
    });
    // A fold between them: in one group, but not close.
    expect(places.get("needs")).toEqual({
      first: false,
      last: true,
      close: false,
      at: at(1),
      named: false,
    });
    expect(places.get("finished")).toEqual({
      first: true,
      last: true,
      close: false,
      at: at(3),
      named: true,
    });
    expect(places.has("fold")).toBe(false);
    expect(places.has("ask")).toBe(false);
  });

  it("starts a new group after a long pause", () => {
    const places = bubblePlaces([
      row("a", "bubble", 0),
      row("b", "bubble", 5),
      row("c", "bubble", 11),
    ]);
    expect([...places.values()].map((p) => [p.first, p.last])).toEqual([
      [true, false],
      [false, true],
      [true, true],
    ]);
  });
});
