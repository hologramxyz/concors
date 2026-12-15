import { page } from "vitest/browser";

/** For stories that measure pixels: a PNG of the window (base64). Only the test run has it. */
(globalThis as { __STORYBOOK_SCREENSHOT__?: () => Promise<string> }).__STORYBOOK_SCREENSHOT__ =
  async () => (await page.screenshot({ base64: true, save: false })) as unknown as string;
