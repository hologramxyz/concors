import { join } from "node:path";
import { defineConfig } from "@playwright/test";

import base from "../../playwright.config.ts";

// The acceptance tests' servers (fixture daemons and the built app), with a 2x window.
const root = join(import.meta.dirname, "../..");
export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: "record.spec.ts",
  outputDir: join(root, "test-results/record-whats-new"),
  timeout: 120_000,
  retries: 0,
  use: {
    ...base.use,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    trace: "off",
    video: "off",
  },
  webServer: [base.webServer ?? []].flat().map((server) => ({ ...server, cwd: root })),
});
