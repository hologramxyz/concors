import { defineConfig, devices } from "@playwright/test";

/**
 * The design system's phone check: the mobile app's web demo (no daemon), whose workspace is the
 * shared UI with the same tokens. `pnpm mobile:demo` rebuilds that bundle from this branch first.
 *
 *   pnpm exec playwright test --config e2e/design-system/mobile.config.ts
 */
export default defineConfig({
  testDir: ".",
  testMatch: "mobile.record.ts",
  outputDir: "../../test-results/design-system-mobile",
  workers: 1,
  timeout: 5 * 60_000,
  use: { ...devices["Pixel 7"], defaultBrowserType: "chromium", baseURL: "http://localhost:8083" },
  webServer: {
    command: "pnpm mobile:demo --port 8083",
    cwd: "../..",
    url: "http://localhost:8083",
    timeout: 240_000,
    env: { CI: "1", EXPO_NO_TELEMETRY: "1", BROWSER: "none" },
  },
});
