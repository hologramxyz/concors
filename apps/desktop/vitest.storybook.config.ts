import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Renders every story in headless Chromium and fails on a render error, a failing `play`
 * function, or an accessibility violation. Kept apart from vite.config.ts's unit tests, which run
 * in Node and need no browser, so `pnpm test` stays quick. The plugins and alias are the ones the
 * app builds with, minus the startup-logo plugin, which only applies to the app's index.html.
 */
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    storybookTest({ configDir: fileURLToPath(new URL("./.storybook", import.meta.url)) }),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  // Listed up front: discovering them mid-run reloads the browser and can fail a test spuriously.
  optimizeDeps: {
    exclude: ["@concors/protocol", "@concors/daemon-client", "@concors/api-client"],
    include: [
      "class-variance-authority",
      "cn",
      "lucide-react",
      "radix-ui",
      "react/jsx-dev-runtime",
      "storybook/test",
      "zod",
    ],
  },
  test: {
    name: "storybook",
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
