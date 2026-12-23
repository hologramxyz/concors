import { expect, it } from "vitest";
import {
  changeWindow,
  clusterFaces,
  clusterLimitFor,
  dismissesDirectory,
  dockLayout,
  emptyWindows,
  fitWindows,
} from "./bot-windows";

it("reserves the launcher, gaps and margins before showing another full chat", () => {
  expect(dockLayout(471).withRail).toBe(false);
  expect(dockLayout(472).withRail).toBe(true);
  expect(dockLayout(787).withDirectory).toBe(false);
  expect(dockLayout(788).withDirectory).toBe(true);
  expect(dockLayout(867).capacity).toBe(1);
  expect(dockLayout(868).capacity).toBe(2);
});

it("keeps separate conversations with the same name and restores without duplicates", () => {
  const a = "private/pm",
    b = "team/pm";
  const pair = changeWindow(changeWindow(emptyWindows, a, "open", 2), b, "open", 2);
  expect(pair.open).toEqual([a, b]);
  expect(fitWindows(pair, 1)).toEqual({ open: [b], minimized: [a], closed: [] });
  const third = changeWindow(pair, "designer", "open", 2);
  expect(third.open).toEqual([b, "designer"]);
  expect(third.minimized).toEqual([a]);
  const restored = changeWindow(third, a, "open", 2);
  expect(restored).toEqual({ open: ["designer", a], minimized: [b], closed: [] });
  expect(changeWindow(restored, a, "open", 2)).toEqual(restored);
});

it("bounds retained windows and distinguishes closing a conversation from minimizing it", () => {
  let state = emptyWindows;
  for (const key of ["a", "b", "c", "d", "e", "f"]) state = changeWindow(state, key, "open", 2);
  expect(state.minimized).toEqual(["d", "c", "b"]);
  state = changeWindow(state, "e", "minimize", 2);
  state = changeWindow(state, "f", "close", 2);
  expect(state).toEqual({ open: [], minimized: ["e", "d", "c"], closed: ["f"] });
  expect(changeWindow(state, "f", "open", 2).closed).toEqual([]);
});

it("closes the bot directory on a press outside it", () => {
  expect(dismissesDirectory({ type: "pointerdown", inside: false })).toBe(true);
  // Inside includes the launcher, which toggles the directory itself.
  expect(dismissesDirectory({ type: "pointerdown", inside: true })).toBe(false);
});

it("closes the bot directory on Escape unless something inside used it", () => {
  expect(dismissesDirectory({ type: "keydown", key: "Escape", handled: false })).toBe(true);
  expect(dismissesDirectory({ type: "keydown", key: "Escape", handled: true })).toBe(false);
  expect(dismissesDirectory({ type: "keydown", key: "Enter", handled: false })).toBe(false);
});

it("shows the first faces of the panel's list, in its order", () => {
  const entries = ["waiting", "unread", "starred", "recent"].map((key) => ({ key }));
  expect(clusterFaces(entries).map((e) => e.key)).toEqual(["waiting", "unread", "starred"]);
  expect(clusterFaces([{ key: "only" }])).toHaveLength(1);
  expect(clusterFaces([])).toEqual([]);
});

it("shows two faces on a phone header row under 360 and three everywhere else", () => {
  const entries = ["b", "waiting", "c", "d"].map((key) => ({ key }));
  expect(clusterFaces(entries, clusterLimitFor(true, 351)).map((e) => e.key)).toEqual([
    "b",
    "waiting",
  ]);
  expect(clusterFaces(entries, clusterLimitFor(true, 366))).toHaveLength(3);
  expect(clusterFaces(entries, clusterLimitFor(true, 406))).toHaveLength(3);
  // Not measured yet, and desktop whatever its width.
  expect(clusterLimitFor(true, 0)).toBe(3);
  expect(clusterLimitFor(false, 300)).toBe(3);
});
