import type { Decorator, Preview } from "@storybook/react-vite";
import { useEffect } from "react";

import { TooltipProvider } from "../src/components/ui/tooltip";
import "../src/styles.css";

/** Light or dark, switched the way the app does it: a `dark` class on the root element. */
const withTheme: Decorator = (Story, context) => {
  const dark = context.globals["theme"] === "dark";
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  return <Story />;
};

const withProviders: Decorator = (Story) => (
  <TooltipProvider>
    <Story />
  </TooltipProvider>
);

const preview: Preview = {
  decorators: [withProviders, withTheme],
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
