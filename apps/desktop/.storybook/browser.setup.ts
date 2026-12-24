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

/** For stories that measure pixels: a PNG of the window (base64). Only the test run has it. */
(globalThis as { __STORYBOOK_SCREENSHOT__?: () => Promise<string> }).__STORYBOOK_SCREENSHOT__ =
  async () => (await page.screenshot({ base64: true, save: false })) as unknown as string;
