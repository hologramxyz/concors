import { expect, it, vi } from "vitest";
import {
  canFloat,
  float,
  fromPage,
  forgetWayBack,
  holdWayBack,
  pendingFloat,
  passWayBack,
  rememberPage,
  rememberWayBack,
  setFloatable,
  took,
} from "./bot-float";

it("returns a full chat to the page it was expanded from, floating", () => {
  setFloatable(["pm", "scribe"]);
  // No way back known yet: nowhere to return to, so no way to float.
  expect(canFloat("pm")).toBe(false);
  const back = vi.fn();
  rememberWayBack("pm", back);
  expect(canFloat("pm")).toBe(true);
  expect(canFloat("scribe")).toBe(false);
  expect(canFloat("designer")).toBe(false);
  float("pm");
  expect(canFloat("pm")).toBe(false);
  expect(back).toHaveBeenCalledOnce();
  expect(pendingFloat()).toBe("pm");
  took("scribe");
  expect(pendingFloat()).toBe("pm");
  took("pm");
  expect(pendingFloat()).toBeNull();
  // The way back is used once; a second return stays on the current page.
  float("pm");
  expect(back).toHaveBeenCalledOnce();
  took("pm");
});

it("returns a full chat opened from a page to that page, with nothing floating", () => {
  setFloatable(["pm", "scribe"]);
  const back = vi.fn();
  rememberPage("pm", back);
  // The full chat switched to another bot on the way.
  passWayBack("pm", "scribe");
  expect(canFloat("scribe")).toBe(true);
  // While it is open, the page it was opened from is still the current one.
  expect(fromPage("scribe")).toBe(true);
  expect(fromPage("pm")).toBe(false);
  float("scribe");
  expect(back).toHaveBeenCalledOnce();
  expect(pendingFloat()).toBeNull();
  expect(fromPage("scribe")).toBe(false);
});

it("knows the page a chat on another machine was opened from, with no way to collapse to it", () => {
  setFloatable(["pm"]);
  rememberPage("pm");
  expect(fromPage("pm")).toBe(true);
  expect(canFloat("pm")).toBe(false);
  float("pm");
});

it("stays on the current page when the chat was opened full page some other way", () => {
  const back = vi.fn();
  rememberWayBack("scribe", back);
  float("pm");
  expect(back).not.toHaveBeenCalled();
  expect(pendingFloat()).toBe("pm");
  took("pm");
  setFloatable([]);
  expect(canFloat("pm")).toBe(false);
});

it("forgets the way back once the full chat is left some other way", () => {
  setFloatable(["pm"]);
  const back = vi.fn();
  rememberWayBack("pm", back);
  forgetWayBack("scribe");
  expect(canFloat("pm")).toBe(true);
  forgetWayBack("pm");
  expect(canFloat("pm")).toBe(false);
  float("pm");
  expect(back).not.toHaveBeenCalled();
  took("pm");
});

it("keeps the way back across an immediate remount, and drops it once the page is left", () => {
  vi.useFakeTimers();
  const back = vi.fn();
  rememberWayBack("pm", back);
  const release = holdWayBack("pm");
  release();
  const again = holdWayBack("pm");
  vi.runAllTimers();
  again();
  vi.runAllTimers();
  float("pm");
  expect(back).not.toHaveBeenCalled();
  took("pm");
  rememberWayBack("pm", back);
  const held = holdWayBack("pm");
  vi.runAllTimers();
  float("pm");
  expect(back).toHaveBeenCalledOnce();
  held();
  took("pm");
  vi.useRealTimers();
});
