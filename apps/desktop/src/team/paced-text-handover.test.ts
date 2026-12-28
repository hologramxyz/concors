import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePacedText } from "./paced-text";

/**
 * A reply's bubble is drawn in one place while its turn runs and in another once it is stored. The
 * stored one takes over in the same render that would have drawn the live one's latest step, so
 * that step has to be known before it is drawn, or the reply goes back to where it was.
 */
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const reply = Array.from(
  { length: 6 },
  (_, i) => `Part ${i + 1} of the reply, in a few words.`,
).join(" ");
let frames: FrameRequestCallback[] = [];
const seen: Record<string, string[]> = { live: [], stored: [] };

function Bubble({ as }: { as: "live" | "stored" }) {
  const { text } = usePacedText(reply, as === "live", "reply-1");
  seen[as]?.push(text);
  return null;
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  vi.stubGlobal("window", {});
});
afterEach(() => vi.unstubAllGlobals());

it("a bubble that takes over carries on from a step not yet drawn", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(async () => {
    renderer = create(createElement(Bubble, { as: "live", key: "live" }));
  });
  const first = seen.live?.at(-1) ?? "";
  expect(first).toBe("Part ");

  // A frame writes more, and the stored bubble takes the live one's place before it is drawn.
  await act(async () => {
    frames.shift()?.(performance.now() + 100);
    renderer?.update(createElement(Bubble, { as: "stored", key: "stored" }));
  });
  const carried = seen.stored?.[0] ?? "";
  expect(carried.length).toBeGreaterThan(first.length);
  expect(reply.startsWith(carried)).toBe(true);
  expect(carried.length).toBeLessThan(reply.length);
});
