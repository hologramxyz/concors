import { setTimeout } from "node:timers/promises";
import { expect, it } from "vitest";
import { diffLineCounts } from "./line-counts.ts";

it("lets the daemon service timers during a batch of expensive rewrites", async () => {
  expect(await diffLineCounts("one\n", "one\ntwo\n")).toEqual({ added: 1, removed: 0 });
  const before = "old line\n".repeat(30_000);
  const after = "new line\n".repeat(30_000);
  const batch = Promise.all(Array.from({ length: 4 }, () => diffLineCounts(before, after)));
  expect(await Promise.race([batch, setTimeout(0, "timer")])).toBe("timer");
  expect(await batch).toEqual([null, null, null, null]);
});
