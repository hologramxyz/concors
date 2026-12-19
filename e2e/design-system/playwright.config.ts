import { defineConfig } from "@playwright/test";
import base from "../../playwright.config.ts";

/**
 * The design system's app check: captures the key screens of the browser build in light and dark
 * (capture.record.ts), against the acceptance suite's own test daemons, so the screenshots show
 * what the app inherits from the tokens and shared components. Not part of any suite (its file is
 * named `*.record.ts`). Writes to screens/design-system/app/.
 *
 *   CONCORS_E2E_WEB_PORT=1491 pnpm exec playwright test --config e2e/design-system/playwright.config.ts
 *
 * DS_CAPTURE=fixes.record.ts takes the fixes round's screens instead (screens/design-system-fixes/).
 */
export default defineConfig({
  ...base,
  testDir: ".",
  testMatch: process.env["DS_CAPTURE"] ?? "capture.record.ts",
  outputDir: "../../test-results/design-system",
  timeout: 5 * 60_000,
  use: {
    ...base.use,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    // A step that cannot find its control fails fast and is noted; the take goes on.
    actionTimeout: 15_000,
  },
  webServer: (Array.isArray(base.webServer) ? base.webServer : []).map((server) => ({
    ...server,
    cwd: "../..",
  })),
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    { name: "dark", use: { colorScheme: "dark" } },
  ],
});
