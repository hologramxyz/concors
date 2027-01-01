import { expect, test } from "vitest";
import { parsePins, parsePlacement, pinnedKeys, togglePin } from "./bot-placement";

test("bots sit along the top right unless the person chose the corner", () => {
  expect(parsePlacement(null)).toBe("top");
  expect(parsePlacement("left")).toBe("top");
  expect(parsePlacement("float")).toBe("float");
});

test("the first three bots are along the top until the person pins their own", () => {
  const keys = ["a", "b", "c", "d", "e"];
  expect(pinnedKeys(keys, null)).toEqual(["a", "b", "c"]);
  // In the list's order, without a bot that is gone.
  expect(pinnedKeys(keys, ["e", "gone", "b"])).toEqual(["b", "e"]);
  expect(pinnedKeys(keys, [])).toEqual([]);
  expect(parsePins("not json")).toBeNull();
  expect(parsePins('["a", 1]')).toEqual(["a"]);
});

test("a fourth pin waits for one to come off", () => {
  expect(togglePin(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  expect(togglePin(["a", "b", "c"], "d")).toEqual(["a", "b", "c"]);
  expect(togglePin(["a", "b", "c"], "b")).toEqual(["a", "c"]);
});
