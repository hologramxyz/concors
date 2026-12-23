import { join, resolve } from "node:path";
import { defineConfig } from "@playwright/test";

import base from "../../playwright.config.ts";
import { SCENE_PORT } from "./scene/port.ts";

// The acceptance tests' servers (fixture daemons and the built app), with a 2x window. A clip of
// a screen that has changed since its release is filmed from that release's checkout instead:
// WHATS_NEW_APP names it, and its servers run from there.
const root = join(import.meta.dirname, "../..");
// Read from where the command runs: Playwright would take a relative server folder from here.
const app = process.env["WHATS_NEW_APP"] ? resolve(process.env["WHATS_NEW_APP"]) : root;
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
    // The GPU, not software drawing: a 3D bot character otherwise slows every screenshot to a
    // crawl and the clip stutters. Metal on a Mac; other systems pick their own.
    launchOptions: {
      args: ["--enable-gpu", "--ignore-gpu-blocklist"].concat(
        process.platform === "darwin" ? ["--use-angle=metal"] : [],
      ),
    },
  },
  webServer: [
    ...[base.webServer ?? []].flat().map((server) => ({ ...server, cwd: app })),
    // The recording scenes (scene/), with the app's components from this checkout.
    {
      command:
        "pnpm --filter @concors/desktop exec vite --config ../../scripts/record-whats-new/scene/vite.config.ts",
      url: `http://127.0.0.1:${SCENE_PORT}/?scene=bot-from-character`,
      cwd: root,
      reuseExistingServer: false,
    },
  ],
});
