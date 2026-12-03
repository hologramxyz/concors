import { describe, expect, it } from "vitest";
import { stepKeysBusy } from "./step-keys";

/** Something focusable inside the given kinds of places, as `closest` sees it. */
const inside = (...matches: string[]) =>
  ({
    closest: (selector: string) =>
      matches.some((match) => selector.includes(match)) ? ({} as Element) : null,
  }) as unknown as EventTarget;

describe("stepKeysBusy", () => {
  it("takes the arrows on the page and on buttons", () => {
    expect(stepKeysBusy(inside())).toBe(false);
    expect(stepKeysBusy(null)).toBe(false);
    expect(stepKeysBusy({} as EventTarget)).toBe(false);
  });
  it("leaves them to fields being typed in", () => {
    expect(stepKeysBusy(inside("textarea"))).toBe(true);
    expect(stepKeysBusy(inside("input"))).toBe(true);
    expect(stepKeysBusy(inside("[contenteditable='true']"))).toBe(true);
  });
  it("leaves them to menus and lists", () => {
    expect(stepKeysBusy(inside("[role='menu']"))).toBe(true);
    expect(stepKeysBusy(inside("[role='listbox']"))).toBe(true);
  });
});
