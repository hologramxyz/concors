import { expect, it } from "vitest";
import { changeWindow, dockLayout, emptyWindows, fitWindows } from "./bot-windows";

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
