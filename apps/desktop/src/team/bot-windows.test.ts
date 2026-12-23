import { expect, it } from "vitest";
import {
  changeWindow,
  clampPlacement,
  clusterFaces,
  clusterLimitFor,
  dismissesDirectory,
  dockLayout,
  emptyWindows,
  fitWindows,
  floatBounds,
  floatMin,
  movePlacement,
  resizePlacement,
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

// A 1200 by 800 pane: 16 margins all round, under its 48 header.
const pane = floatBounds({ width: 1200, height: 800 });
const chat = { left: 400, top: 200, width: 384, height: 480 };

it("keeps a floating chat inside the pane's margins and under its header", () => {
  expect(pane).toEqual({ left: 16, top: 64, right: 1184, bottom: 784 });
  expect(movePlacement(chat, -1000, -1000, pane)).toEqual({ ...chat, left: 16, top: 64 });
  expect(movePlacement(chat, 1000, 1000, pane)).toEqual({ ...chat, left: 800, top: 304 });
  expect(movePlacement(chat, 30, -20, pane)).toEqual({ ...chat, left: 430, top: 180 });
});

it("resizes from any edge or corner, between the minimum and the pane", () => {
  // The opposite edges stay put.
  expect(resizePlacement(chat, "se", 100, 50, pane)).toEqual({ ...chat, width: 484, height: 530 });
  expect(resizePlacement(chat, "nw", -100, -50, pane)).toEqual({
    left: 300,
    top: 150,
    width: 484,
    height: 530,
  });
  expect(resizePlacement(chat, "e", 0, 999, pane)).toEqual(chat);
  // Never under the minimum, whichever side is pulled.
  expect(resizePlacement(chat, "w", 500, 0, pane)).toEqual({
    ...chat,
    left: 400 + 384 - floatMin.width,
    width: floatMin.width,
  });
  expect(resizePlacement(chat, "n", 0, 500, pane)).toMatchObject({
    top: 200 + 480 - floatMin.height,
    height: floatMin.height,
  });
  // Never past the pane: at most the pane less its margins.
  expect(resizePlacement(chat, "se", 5000, 5000, pane)).toEqual({
    left: 400,
    top: 200,
    width: 784,
    height: 584,
  });
  expect(resizePlacement(chat, "nw", -5000, -5000, pane)).toEqual({
    left: 16,
    top: 64,
    width: 768,
    height: 616,
  });
});

it("brings a floating chat back inside a pane that shrank, shrinking it down to the minimum", () => {
  const wide = { left: 600, top: 300, width: 560, height: 460 };
  // Moved in first, while it fits.
  expect(clampPlacement(wide, floatBounds({ width: 900, height: 700 }))).toEqual({
    left: 324,
    top: 224,
    width: 560,
    height: 460,
  });
  // Then shrunk, but not under the minimum.
  expect(clampPlacement(wide, floatBounds({ width: 500, height: 500 }))).toEqual({
    left: 16,
    top: 64,
    width: 468,
    height: 420,
  });
  expect(clampPlacement(wide, floatBounds({ width: 360, height: 440 }))).toEqual({
    left: 16,
    top: 64,
    width: 328,
    height: 360,
  });
});
