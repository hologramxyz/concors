import { expect, test } from "vitest";
import { dockedSidebarWidth, paneColumnCount, paneWindowStart } from "./docked";

test("the sidebar docks on an unfolded phone and a tablet, not on a phone", () => {
  // iPhone Duo unfolded, on its side and upright.
  expect(dockedSidebarWidth(951, 669)).toBe(256);
  expect(dockedSidebarWidth(669, 951)).toBe(256);
  // iPad.
  expect(dockedSidebarWidth(1180, 820)).toBe(256);
  // iPhone Duo folded, upright and on its side, and a phone on its side.
  expect(dockedSidebarWidth(466, 678)).toBeNull();
  expect(dockedSidebarWidth(678, 466)).toBeNull();
  expect(dockedSidebarWidth(932, 430)).toBeNull();
});

test("an unfolded phone on its side and a tablet show two panes, everything else one", () => {
  expect(paneColumnCount(951, 256)).toBe(2);
  expect(paneColumnCount(1180, 256)).toBe(2);
  expect(paneColumnCount(1366, 256)).toBe(3);
  // Upright, two panes beside the sidebar would each be narrower than a phone.
  expect(paneColumnCount(669, 256)).toBe(1);
  // Not docked: a folded phone, whatever its width.
  expect(paneColumnCount(678, null)).toBe(1);
});

test("the shown panes move only as far as the selected one needs", () => {
  // Selecting a pane already shown leaves the row alone.
  expect(paneWindowStart(5, 1, 0, 2)).toBe(0);
  expect(paneWindowStart(5, 2, 1, 2)).toBe(1);
  // One past either end moves it by one.
  expect(paneWindowStart(5, 2, 0, 2)).toBe(1);
  expect(paneWindowStart(5, 0, 1, 2)).toBe(0);
  expect(paneWindowStart(5, 4, 0, 2)).toBe(3);
  // A closed pane or a smaller project pulls the row back in range.
  expect(paneWindowStart(3, 2, 3, 2)).toBe(1);
  expect(paneWindowStart(1, 0, 4, 2)).toBe(0);
  expect(paneWindowStart(0, -1, 2, 2)).toBe(0);
});
