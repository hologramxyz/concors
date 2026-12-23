import { expect, it } from "vitest";
import { columnClear, composerMin, rowStart } from "./dock-room";
import { dockTakes, floatMin, inGap, rowRight, rowWidth } from "./bot-windows";

const pane = (width: number) => [width - rowRight(false), floatMin.width] as const;

it("starts the row of chats beside the page's composer, at the composer's minimum", () => {
  // No conversation on the page: the pane's own margin.
  expect(rowStart([], ...pane(1100))).toBe(16);
  // The gutter, the composer and the gap.
  expect(rowStart([{ left: 0, right: 1100 }], ...pane(1100))).toBe(24 + composerMin + 12);
  // Too narrow for both at their minimums: the row keeps its own, the composer has the rest.
  expect(rowStart([{ left: 0, right: 700 }], ...pane(700))).toBe(700 - 72 - 320);
});

it("clears the pane at the row's end of a split, or the one before it if that is too narrow", () => {
  const split = [
    { left: 0, right: 600 },
    { left: 600, right: 1400 },
  ];
  expect(rowStart(split, ...pane(1400))).toBe(600 + 24 + composerMin + 12);
  const narrow = [
    { left: 0, right: 900 },
    { left: 900, right: 1300 },
  ];
  expect(rowStart(narrow, ...pane(1300))).toBe(24 + composerMin + 12);
});

it("clears a column of what reaches it, and not one with no room for a composer", () => {
  expect(columnClear(468, 0, 1100)).toBe(468);
  // Beside a 400 wide thread, only what comes past the thread.
  expect(columnClear(468, 400, 700)).toBe(68);
  expect(columnClear(468, 500, 600)).toBe(0);
  expect(columnClear(468, 0, 500)).toBe(0);
});

it("counts what the chats and the list take, no more than the row shows", () => {
  const row = rowWidth(1100, false);
  expect(dockTakes([], row, false)).toBe(0);
  expect(dockTakes([], rowWidth(1100, true), true)).toBe(rowRight(true));
  expect(dockTakes([384], row, false)).toBe(72 + 384 + 12);
  expect(dockTakes([384, 384], row, false)).toBe(72 + 780 + 12);
  expect(dockTakes([384, 384, 384], 600, false)).toBe(72 + 600 + 12);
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
