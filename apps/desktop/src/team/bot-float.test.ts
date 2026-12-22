import { expect, it, vi } from "vitest";
import {
  canFloat,
  float,
  forgetWayBack,
  holdWayBack,
  pendingFloat,
  rememberWayBack,
  setFloatable,
  took,
} from "./bot-float";

it("returns a full chat to the page it was expanded from, floating", () => {
  setFloatable(["pm", "scribe"]);
  expect(canFloat("pm")).toBe(true);
  expect(canFloat("designer")).toBe(false);
  const back = vi.fn();
  rememberWayBack("pm", back);
  float("pm");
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
  const back = vi.fn();
  rememberWayBack("pm", back);
  forgetWayBack("scribe");
  forgetWayBack("pm");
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
