import { configure } from "storybook/test";
import { afterEach } from "vitest";
import { page } from "vitest/browser";

// A closed popover stays in the accessibility tree through its exit animation.
// Let interaction tests observe the unmount even on a slow browser worker.
configure({ asyncUtilTimeout: 5000 });

// Storybook leaves a story mounted until the next one starts, so the next test's 15 seconds paid
// for taking it down. After a story full of moving characters that took several seconds here,
// and on a slower runner the next story timed out before it had rendered. Loading a story again
// is the one public call that unmounts what is on the page, so each test takes down its own.
afterEach(async (context) => {
  await (context as { story?: { load?: () => Promise<void> } }).story?.load?.();
});

// Headless Chromium has no GPU, so it draws each bot's 3D character on the CPU, on the page's own
// thread: one frame took 300 to 700ms on one core, long enough for a story's five-second wait to
// run out before the animation it waits for got a frame. Without WebGL the app draws the same
// character's flat glyph, as it does on a machine that has none, and no story reads the 3D drawing.
const getContext = HTMLCanvasElement.prototype.getContext as (
  this: HTMLCanvasElement,
  ...args: unknown[]
) => unknown;
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
  return String(args[0]).startsWith("webgl") ? null : getContext.apply(this, args);
} as HTMLCanvasElement["getContext"];

/** For stories that measure pixels: a PNG of the window (base64). Only the test run has it. */
(globalThis as { __STORYBOOK_SCREENSHOT__?: () => Promise<string> }).__STORYBOOK_SCREENSHOT__ =
  async () => (await page.screenshot({ base64: true, save: false })) as unknown as string;
