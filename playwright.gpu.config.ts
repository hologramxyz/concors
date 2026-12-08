import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

// Opt-in: specs that only mean something where WebGL draws on the GPU, against the default run's
// daemons and built app. Full Chromium rather than the headless shell, which draws on the CPU. The
// default config does not pick these up (they end in .gpu.ts), so default and CI runs skip them.
//   pnpm exec playwright test --config playwright.gpu.config.ts
export default defineConfig({
  ...base,
  testMatch: "supervisor-bot-body-pending.gpu.ts",
  use: {
    ...base.use,
    channel: "chromium",
    launchOptions: { args: ["--ignore-gpu-blocklist", "--enable-gpu-rasterization"] },
  },
});
