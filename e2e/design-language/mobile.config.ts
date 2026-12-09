import { defineConfig, devices } from "@playwright/test";

/**
 * EXPLORATION ONLY (explore/design-language, never merged). The phone-width key screen for today's
 * look and each direction, from the mobile app's web demo, which needs no daemon. The workspace
 * runs in an iframe whose stylesheet is the shared one, so the direction is set on that frame's
 * root, as the desktop switch sets it on its own.
 *
 *   pnpm exec playwright test --config e2e/design-language/mobile.config.ts
 */
export default defineConfig({
  testDir: ".",
  testMatch: "mobile.record.ts",
  outputDir: "../../test-results/design-language-mobile",
  workers: 1,
  timeout: 5 * 60_000,
  use: { ...devices["Pixel 7"], defaultBrowserType: "chromium", baseURL: "http://localhost:8083" },
  webServer: {
    command: "pnpm mobile:demo --port 8083",
    cwd: "../..",
    url: "http://localhost:8083",
    timeout: 180_000,
    reuseExistingServer: !!process.env["DL_REUSE"],
    env: { CI: "1", EXPO_NO_TELEMETRY: "1", BROWSER: "none" },
  },
});
