import { defineConfig } from "@playwright/test";

/**
 * Records the scripted bots demo video, once in the dark theme and once in the light one. Not
 * part of the acceptance suite: its file is named `*.record.ts`, which the suite's config does not
 * match, and it builds the web app into a folder of its own. Each take starts a fresh demo daemon
 * (`daemon.ts`) on a port of its own.
 *
 *   pnpm exec playwright test --config e2e/demo/playwright.config.ts
 *   pnpm exec playwright test --config e2e/demo/playwright.config.ts --project dark
 *
 * The videos land in screens/supervisor-bots/demo/ as bots-demo-dark and bots-demo-light, .webm,
 * plus .mp4 when ffmpeg is installed.
 */
const port = 1449;
const baseURL = `http://localhost:${port}`;
export default defineConfig({
  testDir: ".",
  testMatch: "*.record.ts",
  outputDir: "../../test-results/demo",
  workers: 1,
  timeout: 10 * 60_000,
  use: { baseURL, viewport: { width: 1440, height: 900 } },
  projects: [
    { name: "dark", use: { colorScheme: "dark" } },
    { name: "light", use: { colorScheme: "light" } },
  ],
  webServer: {
    command: `pnpm --filter @concors/desktop exec vite build --outDir ../../test-results/demo-web && pnpm --filter @concors/desktop exec vite preview --outDir ../../test-results/demo-web --port ${port} --strictPort`,
    cwd: "../..",
    url: baseURL,
    env: { VITE_CONCORS_DAEMON_URL: "ws://127.0.0.1:7449/ws" },
    // While working on the script: DEMO_REUSE=1 keeps an already running build.
    reuseExistingServer: !!process.env["DEMO_REUSE"],
    timeout: 240_000,
  },
});
