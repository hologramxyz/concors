import { expect, it } from "vitest";
import {
  changeWindow,
  clampSize,
  clusterFaces,
  clusterLimitFor,
  dismissesDirectory,
  dockLayout,
  inGap,
  railClearance,
  rowLayout,
  rowPast,
  rowRest,
  rowRight,
  rowStop,
  rowWidth,
  emptyWindows,
  fitWindows,
  floatMaxHeight,
  floatMin,
  floatRoom,
  resizeSize,
  restoreRow,
} from "./bot-windows";

it("leaves room below a narrow composer for the rail, including the extra count", () => {
  expect([0, 1, 2, 3, 4, 13].map(railClearance)).toEqual([76, 76, 108, 140, 172, 172]);
});

it("ends the row of chats just left of the rail, or of the panel while it is open", () => {
  // The rail's 16 margin, its 44 and the 12 gap; or the margin, the 360 panel and the gap.
  expect(rowRight(false)).toBe(72);
  expect(rowRight(true)).toBe(388);
  expect(rowWidth(1200, false)).toBe(1112);
  expect(rowWidth(1200, true)).toBe(796);
  // Narrower than one chat at its minimum beside the rail: one surface at a time, as before.
  expect(dockLayout(407).narrow).toBe(true);
  expect(dockLayout(408).narrow).toBe(false);
  expect(dockLayout(407).capacity).toBe(1);
});

it("shows as many chats as fit side by side, the oldest going back to its icon", () => {
  // 512 each with 12 between, in the pane less its 16 margin and the 72 the rail keeps.
  expect(dockLayout(408).capacity).toBe(1);
  expect(dockLayout(88 + 1035).capacity).toBe(1);
  expect(dockLayout(88 + 1036).capacity).toBe(2);
  expect(dockLayout(88 + 1560).capacity).toBe(3);
  // The Bots list, open, is 360 where the rail was 44: two chats need that much more.
  expect(dockLayout(88 + 1036, true).capacity).toBe(1);
  expect(dockLayout(88 + 1036 + 315, true).capacity).toBe(1);
  expect(dockLayout(88 + 1036 + 316, true).capacity).toBe(2);
});

it("puts the newest chat at the right end, and scrolls by exactly what does not fit", () => {
  // Two fit: against the right end, oldest on the left.
  expect(rowLayout([384, 384], 1112)).toEqual({ lefts: [332, 728], range: 0, total: 780 });
  // Four do not: the row scrolls by what is over, and at rest the oldest starts that far off.
  expect(rowLayout([384, 384, 384, 384], 1112)).toEqual({
    lefts: [-460, -64, 332, 728],
    range: 460,
    total: 1572,
  });
  // The panel open narrows the row, so the same chats slide left.
  expect(rowLayout([384, 384], 796).lefts).toEqual([16, 412]);
  // Widening one pushes the chats before it left, never squeezing them.
  expect(rowLayout([384, 600], 1112)).toEqual({ lefts: [116, 512], range: 0, total: 996 });
  expect(rowLayout([], 1112)).toEqual({ lefts: [], range: 0, total: 0 });
});

it("keeps separate conversations with the same name and restores without duplicates", () => {
  const a = "private/pm",
    b = "team/pm";
  const pair = changeWindow(changeWindow(emptyWindows, a, "open", 2), b, "open", 2);
  expect(pair.open).toEqual([a, b]);
  expect(fitWindows(pair, 1)).toEqual({ open: [b], minimized: [a], recent: [b, a] });
  const third = changeWindow(pair, "designer", "open", 2);
  expect(third.open).toEqual([b, "designer"]);
  expect(third.minimized).toEqual([a]);
  const restored = changeWindow(third, a, "open", 2);
  expect(restored).toEqual({ open: ["designer", a], minimized: [b], recent: [a, "designer", b] });
  expect(changeWindow(restored, a, "open", 2)).toEqual(restored);
});

it("bounds retained windows and distinguishes closing a conversation from minimizing it", () => {
  let state = emptyWindows;
  for (const key of ["a", "b", "c", "d", "e", "f"]) state = changeWindow(state, key, "open", 2);
  expect(state.minimized).toEqual(["d", "c", "b"]);
  state = changeWindow(state, "e", "minimize", 2);
  state = changeWindow(state, "f", "close", 2);
  expect(state).toEqual({ open: [], minimized: ["e", "d", "c"], recent: ["f", "e", "d"] });
  expect(changeWindow(state, "f", "open", 2).recent).toEqual(["f", "e", "d"]);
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

// A chat on the foot of a pane from (240, 0), its bottom-right at (1424, 784): a 16 margin at
// the left and under the 48 header.
const room = floatRoom({ right: 1424, bottom: 784 }, { left: 240, top: 0 });
const chat = { width: 384, height: 480 };

it("lets a floating chat grow to the pane's left margin and the margin under its header", () => {
  expect(room).toEqual({ width: 1168, height: 720 });
  expect(floatMaxHeight(784)).toBe(720);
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

it("puts the floating row back as it was when a chat expanded, the collapsing chat in its place", () => {
  const row = { open: ["a", "b", "c"], minimized: ["d"], chat: "b" };
  expect(restoreRow(row, "b", Infinity)).toEqual({
    open: ["a", "b", "c"],
    minimized: ["d"],
    recent: [],
  });
  // The full page switched to another bot: it takes the place of the one that expanded.
  expect(restoreRow(row, "d", Infinity)).toEqual({
    open: ["a", "d", "c"],
    minimized: [],
    recent: [],
  });
  expect(restoreRow(row, "c", Infinity).open).toEqual(["a", "c"]);
  // A narrow pane shows one: the one collapsing, wherever it was.
  expect(restoreRow(row, "b", 1).open).toEqual(["b"]);
  expect(restoreRow({ ...row, chat: "c" }, "c", 1)).toEqual({
    open: ["c"],
    minimized: ["b", "a", "d"],
    recent: [],
  });
});

it("finds the gap between two chats, over the height both have", () => {
  const boxes = [
    { left: 412, right: 796, top: 300, bottom: 800 },
    { left: 0, right: 400, top: 200, bottom: 800 },
  ];
  expect(inGap({ x: 406, y: 500 }, boxes)).toBe(true);
  expect(inGap({ x: 406, y: 250 }, boxes)).toBe(false);
  expect(inGap({ x: 406, y: 810 }, boxes)).toBe(false);
  expect(inGap({ x: 200, y: 500 }, boxes)).toBe(false);
  expect(inGap({ x: 802, y: 500 }, boxes)).toBe(false);
});

it("knows how far the row's chats go past its left edge, or how much room is left", () => {
  // Two on a normal window fit; a third goes past.
  expect(rowPast([384, 384], rowWidth(1100, false))).toBe(780 - 1012);
  expect(rowPast([384, 384, 384], rowWidth(1100, false))).toBe(1176 - 1012);
});

it("never rests with a chat cut a few pixels past the row's left edge", () => {
  expect(rowRest(-40)).toEqual({ whole: true, push: 0 });
  // They nearly fit: they take that much of the margin, and are all there.
  expect(rowRest(7)).toEqual({ whole: true, push: 0 });
  // Too much for that: the oldest goes past by the fade's length.
  expect(rowRest(9)).toEqual({ whole: false, push: 39 });
  expect(rowRest(40)).toEqual({ whole: false, push: 8 });
  // Enough goes past for the whole fade as it is.
  expect(rowRest(48)).toEqual({ whole: false, push: 0 });
  expect(rowRest(300)).toEqual({ whole: false, push: 0 });
});

it("ends a swipe with the oldest chat whole or clear of the edge, whichever is nearer", () => {
  expect(rowStop(0)).toBe(0);
  expect(rowStop(10)).toBe(0);
  expect(rowStop(30)).toBe(48);
  expect(rowStop(120)).toBe(120);
});
