import { defineConfig } from "@playwright/test";

/**
 * EXPLORATION ONLY (explore/design-language-v2, never merged). Captures the key screens, and a short
 * walkthrough video, for today's look and each design language direction, from the same story
 * seeded by `scene.ts` on `daemon.ts`. Not part of any suite: its files are named `*.record.ts`.
 *
 *   DESIGN=off pnpm exec playwright test --config e2e/design-language/playwright.config.ts
 *   DESIGN=a   pnpm exec playwright test --config e2e/design-language/playwright.config.ts --project dark
 *
 * DESIGN is off (today's look), a, b or c. Screenshots land in screens/design-language/<design>/,
 * videos in ../design-language-videos/v2/ beside the repository, never in git. DL_REUSE=1 keeps an
 * already running build.
 */
const port = 1459;
const baseURL = `http://localhost:${port}`;
export default defineConfig({
  testDir: ".",
  testMatch: "capture.record.ts",
  outputDir: "../../test-results/design-language",
  workers: 1,
  timeout: 10 * 60_000,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    actionTimeout: 20_000,
  },
  projects: [
    { name: "light", use: { colorScheme: "light" } },
    { name: "dark", use: { colorScheme: "dark" } },
  ],
  webServer: {
    command: `pnpm --filter @concors/desktop exec vite build --outDir ../../test-results/design-language-web && pnpm --filter @concors/desktop exec vite preview --outDir ../../test-results/design-language-web --port ${port} --strictPort`,
    cwd: "../..",
    url: baseURL,
    env: { VITE_CONCORS_DAEMON_URL: "ws://127.0.0.1:7459/ws" },
    reuseExistingServer: !!process.env["DL_REUSE"],
    timeout: 240_000,
  },
});
