import { configure } from "storybook/test";
import { page } from "vitest/browser";

// A closed popover stays in the accessibility tree through its exit animation.
// Let interaction tests observe the unmount even on a slow browser worker.
configure({ asyncUtilTimeout: 5000 });

/** For stories that measure pixels: a PNG of the window (base64). Only the test run has it. */
(globalThis as { __STORYBOOK_SCREENSHOT__?: () => Promise<string> }).__STORYBOOK_SCREENSHOT__ =
  async () => (await page.screenshot({ base64: true, save: false })) as unknown as string;
