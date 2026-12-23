import { expect, it } from "vitest";
import {
  changeWindow,
  clampSize,
  clusterFaces,
  clusterLimitFor,
  dismissesDirectory,
  dockLayout,
  emptyWindows,
  fitWindows,
  floatMaxHeight,
  floatMin,
  floatRoom,
  resizeSize,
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

// A chat in its corner of a pane from (240, 0), its bottom-right at (1424, 784): 16 margins all
// round, under the 48 header.
const room = floatRoom({ right: 1424, bottom: 784 }, { left: 240, top: 0 });
const chat = { width: 384, height: 480 };

it("lets a floating chat grow to the pane's left margin and the margin under its header", () => {
  expect(room).toEqual({ width: 1168, height: 720 });
  expect(floatMaxHeight(800)).toBe(720);
});

it("resizes from the top, the left and the corner between, up and left making it larger", () => {
  expect(resizeSize(chat, "n", 999, -50, room)).toEqual({ width: 384, height: 530 });
  expect(resizeSize(chat, "w", -100, 999, room)).toEqual({ width: 484, height: 480 });
  expect(resizeSize(chat, "nw", -100, -50, room)).toEqual({ width: 484, height: 530 });
  // Never under the minimum.
  expect(resizeSize(chat, "nw", 500, 500, room)).toEqual(floatMin);
  // Never past the room.
  expect(resizeSize(chat, "nw", -5000, -5000, room)).toEqual(room);
});

it("shrinks a chosen size to fit a smaller pane, down to the minimum", () => {
  const big = { width: 900, height: 700 };
  expect(clampSize(big, { width: 600, height: 500 })).toEqual({ width: 600, height: 500 });
  expect(clampSize(big, { width: 2000, height: 2000 })).toEqual(big);
  // Only a pane smaller than the minimum makes it smaller still.
  expect(clampSize(big, { width: 300, height: 340 })).toEqual({ width: 300, height: 340 });
  expect(clampSize({ width: 100, height: 100 }, room)).toEqual(floatMin);
});
