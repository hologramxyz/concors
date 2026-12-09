import { describe, expect, it } from "vitest";
import { ConversationHistory } from "./conversation-history";
import { keep, sameList, sameMap, sameRow, sameRows, sameSet } from "./stable-rows";
import type { TimelineEntry } from "./thinking";

const item = (id: string, text = id): TimelineEntry => ({
  id,
  sessionId: "00000000-0000-4000-8000-000000000001",
  turnId: "turn",
  position: 0,
  revision: 0,
  kind: "tool",
  title: "Tool",
  text,
  detail: "",
  status: "completed",
  createdAt: "2026-09-11T00:00:00.000Z",
});
// Rows as the timeline derives them: fresh objects each time, equal in value.
const derive = (streamed: string) => [
  { ...item("activity:t1"), activity: [item("a"), { ...item("b"), quiet: true as const }] },
  { ...item("a1"), answered: [item("a1"), item("a2")] },
  { ...item("g"), group: [item("g"), item("h")] },
  item("reply", streamed),
];

describe("sameRow", () => {
  it("finds rebuilt rows equal, down to their nested rows, and the streamed one changed", () => {
    const first = derive("Hello");
    const next = derive("Hello, world");
    first.slice(0, 3).forEach((row, index) => expect(sameRow(row, next[index]!)).toBe(true));
    expect(sameRow(first[3]!, next[3]!)).toBe(false);
    expect(sameRows(first, derive("Hello"))).toBe(true);
    expect(sameRows(first, next)).toBe(false);
  });

  it("tells apart any changed, added or missing field, nested or not", () => {
    const [activity, answered] = derive("Hello");
    expect(sameRow(activity!, { ...activity!, activity: [item("a"), item("b")] })).toBe(false);
    expect(sameRow(activity!, { ...activity!, activity: [item("a")] })).toBe(false);
    expect(sameRow(answered!, { ...answered!, answered: [item("a1"), item("a2", "x")] })).toBe(
      false,
    );
    expect(sameRow(item("a"), { ...item("a"), quiet: true })).toBe(false);
    expect(sameRow({ ...item("a"), quiet: true }, item("a"))).toBe(false);
    expect(sameRow(item("a"), { ...item("a"), revision: 1 })).toBe(false);
    expect(sameRow(item("a"), { ...item("a"), presentation: { type: "shell" } })).toBe(false);
  });
});

describe("keep", () => {
  it("returns this chat's previous value while it is equal, and the new one once it changes", () => {
    const history = new ConversationHistory(async () => {
      throw new Error("unused");
    });
    const other = new ConversationHistory(async () => {
      throw new Error("unused");
    });
    const first = keep(history, "replies", new Set(["a"]), sameSet);
    expect(keep(history, "replies", new Set(["a"]), sameSet)).toBe(first);
    expect(keep(other, "replies", new Set(["a"]), sameSet)).not.toBe(first);
    const changed = keep(history, "replies", new Set(["a", "b"]), sameSet);
    expect([...changed]).toEqual(["a", "b"]);
    expect(keep(history, "replies", new Set(["a", "b"]), sameSet)).toBe(changed);
  });

  it("compares lists, sets and maps by their entries", () => {
    expect(sameList(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameList(["a"], ["a", "b"])).toBe(false);
    expect(sameSet(new Set([1, 2]), new Set([2, 1]))).toBe(true);
    expect(sameSet(new Set([1]), new Set([2]))).toBe(false);
    expect(sameMap(new Map([["a", "1s"]]), new Map([["a", "1s"]]))).toBe(true);
    expect(sameMap(new Map([["a", "1s"]]), new Map([["a", "2s"]]))).toBe(false);
    expect(sameMap(new Map([["a", undefined]]), new Map([["b", undefined]]))).toBe(false);
  });
});
