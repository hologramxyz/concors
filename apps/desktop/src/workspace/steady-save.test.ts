import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  afterBusyDelay,
  BUSY_LOOK_DELAY_MS,
  clearSteadyControls,
  markSteadyControls,
} from "./steady-save";

describe("afterBusyDelay", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows busy only once the save has been pending for half a second", () => {
    const show = vi.fn();
    afterBusyDelay(show);
    vi.advanceTimersByTime(BUSY_LOOK_DELAY_MS - 1);
    expect(show).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenCalledOnce();
  });

  it("never shows busy for a save that settles sooner", () => {
    const show = vi.fn();
    const cancel = afterBusyDelay(show);
    vi.advanceTimersByTime(120);
    cancel();
    vi.advanceTimersByTime(BUSY_LOOK_DELAY_MS * 2);
    expect(show).not.toHaveBeenCalled();
  });
});

describe("steady controls", () => {
  /** A stand-in for the page: each control knows whether it is enabled and which marks it has. */
  const page = (controls: { enabled: boolean; marks: Set<string> }[]) => ({
    querySelectorAll: (selector: string) =>
      controls
        .filter((control) => (selector.startsWith("[") ? control.marks.size > 0 : control.enabled))
        .map((control) => ({
          setAttribute: (name: string) => control.marks.add(name),
          removeAttribute: (name: string) => control.marks.delete(name),
        })),
  });

  it("marks the controls enabled before a save, never one already disabled, and clears them", () => {
    const send = { enabled: true, marks: new Set<string>() };
    const empty = { enabled: false, marks: new Set<string>() };
    const root = page([send, empty]) as unknown as ParentNode;
    markSteadyControls(root, () => "1");
    expect([...send.marks]).toEqual(["data-steady-while-saving"]);
    expect(empty.marks.size).toBe(0);
    clearSteadyControls(root);
    expect(send.marks.size).toBe(0);
  });

  it("leaves a control that shows only on hover as its own rules have it", () => {
    const close = { enabled: true, marks: new Set<string>() };
    markSteadyControls(page([close]) as unknown as ParentNode, () => "0");
    expect(close.marks.size).toBe(0);
  });
});
