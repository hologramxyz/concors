import { expect, test } from "vitest";
import { dockedSidebarWidth } from "./docked";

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
