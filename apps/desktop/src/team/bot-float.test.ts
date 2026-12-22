import { expect, it, vi } from "vitest";
import { canFloat, float, pendingFloat, rememberWayBack, setFloatable, took } from "./bot-float";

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
