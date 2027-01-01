import type { Decorator, Preview } from "@storybook/react-vite";
import { useEffect } from "react";

import { IconProvider } from "../src/components/icon-provider";
import { TooltipProvider } from "../src/components/ui/tooltip";
import { markPointerFocus } from "../src/lib/pointer-focus";
import "../src/styles.css";
import "./preview.css";
import { finishScriptAnimations } from "./script-animations";

// Focus is marked as in the app (main.tsx): keyboard focus draws the full ring, a click does not.
markPointerFocus();

/**
 * Light or dark, switched the way the app does it: a `dark` class on the root element. The story
 * tests run once per mode; their setup file (dark-mode.setup.ts) picks dark over the toolbar.
 */
const withTheme: Decorator = (Story, context) => {
  const forced = (globalThis as { __STORYBOOK_THEME__?: string }).__STORYBOOK_THEME__;
  const dark = (forced ?? context.globals["theme"]) === "dark";
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  return <Story />;
};

const withProviders: Decorator = (Story) => (
  <IconProvider>
    <TooltipProvider>
      <Story />
    </TooltipProvider>
  </IconProvider>
);

const preview: Preview = {
  decorators: [withProviders, withTheme],
  // Before the accessibility check, which Storybook runs after this: hooks run last to first, and
  // the addon's comes before the project's. Only in the test run; the Storybook people open waits
  // for every animation by itself.
  afterEach: async () => {
    if ("__vitest_browser__" in globalThis) await finishScriptAnimations();
  },
  globalTypes: {
    theme: {
      description: "Color mode",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "light", title: "Light", icon: "sun" },
          { value: "dark", title: "Dark", icon: "moon" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light" },
  parameters: {
    layout: "centered",
    controls: { matchers: { color: /(background|color)$/i } },
    // Accessibility violations fail the story's test, in the Vitest run and in CI.
    a11y: { test: "error" },
  },
};

export default preview;
