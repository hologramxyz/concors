import type { StorybookConfig } from "@storybook/react-vite";
import type { PluginOption } from "vite";

/**
 * Storybook for the desktop app's shared UI. It reuses vite.config.ts (aliases, Tailwind, React),
 * so a story renders exactly what the app would; stories run in a plain browser, where `@/tauri`
 * already falls back to its web behaviour, as it does for `pnpm desktop:web:dev`.
 */
const config: StorybookConfig = {
  stories: ["../src/**/*.stories.tsx"],
  addons: ["@storybook/addon-a11y", "@storybook/addon-vitest"],
  framework: "@storybook/react-vite",
  core: { disableTelemetry: true },
  viteFinal(config) {
    // The startup-logo plugin fills a slot in the app's index.html and refuses any page without
    // it, which includes Storybook's own iframe.
    config.plugins = withoutPlugin(config.plugins ?? [], "concors:startup-logo-mark");
    return config;
  },
};

function withoutPlugin(plugins: PluginOption[], name: string): PluginOption[] {
  return plugins
    .map((plugin) => (Array.isArray(plugin) ? withoutPlugin(plugin, name) : plugin))
    .filter((plugin) => !(plugin && "name" in plugin && plugin.name === name));
}

export default config;
