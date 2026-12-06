import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { mergeItem, mergeItems } from "./conversation.ts";

const item = (id: string, position: number, revision = 0): AgentItem => ({
  id,
  sessionId: "00000000-0000-4000-8000-000000000001",
  turnId: "turn",
  position,
  revision,
  kind: "assistant",
  title: "Codex",
  text: `${id}@${revision}`,
  detail: "",
  status: "completed",
  createdAt: "2026-09-11T00:00:00.000Z",
});

describe("mergeItem", () => {
  const current = [item("a", 0), item("b", 1), item("c", 2, 3)];

  it("replaces a streamed row in place, keeping every other row", () => {
    const next = item("c", 2, 4);
    const merged = mergeItem(current, next);
    expect(merged).toEqual([current[0], current[1], next]);
    expect(merged[0]).toBe(current[0]);
    expect(merged[1]).toBe(current[1]);
    expect(current[2]!.revision).toBe(3);
  });

  it("ignores an older revision without a new list", () => {
    expect(mergeItem(current, item("c", 2, 2))).toBe(current);
  });

  it("appends a new last row and falls back to a full merge for anything else", () => {
    expect(mergeItem(current, item("d", 5))).toEqual([...current, item("d", 5)]);
    expect(mergeItem([], item("d", 5))).toEqual([item("d", 5)]);
    expect(mergeItem(current, item("x", 1))).toEqual(mergeItems(current, [item("x", 1)]));
    expect(mergeItem(current, item("a", 9, 1))).toEqual(mergeItems(current, [item("a", 9, 1)]));
  });

  it("agrees with mergeItems on random updates", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let fast: AgentItem[] = [];
    let full: AgentItem[] = [];
    for (let step = 0; step < 2000; step++) {
      const update = item(`i${random(40)}`, random(60), random(5));
      fast = mergeItem(fast, update);
      full = mergeItems(full, [update]);
      expect(fast).toEqual(full);
    }
  });
});
