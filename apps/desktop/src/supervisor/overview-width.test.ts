import { expect, test } from "vitest";
import {
  clampOverviewWidth,
  DEFAULT_OVERVIEW_WIDTH,
  OVERVIEW_WIDTH_KEY,
  overviewBounds,
  savedOverviewWidth,
  SUPERVISOR_PANEL_WIDTHS,
} from "./overview-width";

test("Overview leaves room for the chat and has a desktop maximum", () => {
  expect(overviewBounds(1400)).toEqual({ min: 240, max: 560 });
  expect(overviewBounds(700)).toEqual({ min: 240, max: 420 });
  expect(overviewBounds(350)).toEqual({ min: 210, max: 210 });
  expect(clampOverviewWidth(450, overviewBounds(700))).toBe(420);
  expect(clampOverviewWidth(180, overviewBounds(700))).toBe(240);
});

test("Overview restores a valid saved width and ignores an invalid preference", () => {
  expect(savedOverviewWidth("488")).toBe(488);
  for (const stored of [null, "", "garbage", "239", "561", "450.5"]) {
    expect(savedOverviewWidth(stored)).toBe(DEFAULT_OVERVIEW_WIDTH);
  }
});

test("the Supervisor panel beside Overview keeps its own width and limits", () => {
  expect(savedOverviewWidth(null, SUPERVISOR_PANEL_WIDTHS)).toBe(400);
  expect(savedOverviewWidth("319", SUPERVISOR_PANEL_WIDTHS)).toBe(400);
  expect(savedOverviewWidth("480", SUPERVISOR_PANEL_WIDTHS)).toBe(480);
  expect(overviewBounds(1400, SUPERVISOR_PANEL_WIDTHS)).toEqual({ min: 320, max: 560 });
  expect(SUPERVISOR_PANEL_WIDTHS.key).not.toBe(OVERVIEW_WIDTH_KEY);
});
