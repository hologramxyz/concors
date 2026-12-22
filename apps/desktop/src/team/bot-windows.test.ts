import { expect, it } from "vitest";
import {
  changeWindow,
  directoryClearance,
  dockLayout,
  emptyWindows,
  fitWindows,
} from "./bot-windows";

it("reserves the launcher, gaps and margins before showing another full chat", () => {
  expect(dockLayout(599).withRail).toBe(false);
  expect(dockLayout(600).withRail).toBe(true);
  expect(dockLayout(971).withDirectory).toBe(false);
  expect(dockLayout(972).withDirectory).toBe(true);
  expect(dockLayout(1123).capacity).toBe(1);
  expect(dockLayout(1124).capacity).toBe(2);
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

it("lifts the bot directory above the composers it would cover", () => {
  const panel = { top: 0, bottom: 800 };
  const directory = { left: 600, right: 960 };
  const composer = { top: 650, bottom: 780, left: 200, right: 940 };
  expect(directoryClearance(panel, directory, [])).toEqual({ bottom: 16 });
  // An approval above the composer counts: the directory clears the higher of the two.
  const approval = { ...composer, top: 480, bottom: 640 };
  expect(directoryClearance(panel, directory, [composer, approval])).toEqual({
    bottom: 336,
    height: 416,
  });
  // A composer to the side, or one hidden (no height), leaves the directory where it was.
  const aside = { ...composer, right: 600 };
  const hidden = { ...composer, top: 0, bottom: 0 };
  expect(directoryClearance(panel, directory, [aside, hidden])).toEqual({ bottom: 16 });
  // Too little room above: covering the composer beats a list too short to use.
  expect(directoryClearance(panel, directory, [{ ...composer, top: 200 }])).toEqual({
    bottom: 16,
  });
});
