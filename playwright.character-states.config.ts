import { defineConfig } from "@playwright/test";

// Opt-in: the Supervisor's character states matrix (e2e/character-states.gpu.ts), in full Chromium
// with the GPU rather than the headless shell, which draws WebGL on the CPU. It starts no daemon
// and no app server (the spec serves its own test page), and the default config does not pick it
// up, so the normal runs stay as they are.
//   pnpm exec playwright test --config playwright.character-states.config.ts
export default defineConfig({
  testDir: "./e2e",
  testMatch: "character-states.gpu.ts",
  workers: 1,
  timeout: 20 * 60_000,
  reporter: [["list"]],
  use: {
    channel: "chromium",
    headless: true,
    viewport: { width: 1360, height: 850 },
    deviceScaleFactor: 2,
    launchOptions: { args: ["--ignore-gpu-blocklist", "--enable-gpu-rasterization"] },
  },
});
