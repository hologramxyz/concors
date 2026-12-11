import { defineConfig } from "@playwright/test";

/**
 * Screenshots every Storybook story (stories.record.ts) from a dev Storybook on port 6007.
 *
 *   pnpm exec playwright test --config e2e/design-system/stories.config.ts
 */
export default defineConfig({
  testDir: ".",
  testMatch: "stories.record.ts",
  outputDir: "../../test-results/design-system-stories",
  workers: 1,
  use: {
    baseURL: "http://localhost:6007",
    viewport: { width: 1100, height: 760 },
    deviceScaleFactor: 1,
  },
  webServer: {
    command: "pnpm --filter @concors/desktop exec storybook dev -p 6007 --ci --no-open",
    cwd: "../..",
    url: "http://localhost:6007/index.json",
    timeout: 240_000,
  },
});
