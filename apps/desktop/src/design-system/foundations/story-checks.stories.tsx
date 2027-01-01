import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

// How the story tests themselves behave, not a part of the design system: kept out of the sidebar.
const meta: Meta = { title: "Foundations/Story checks", tags: ["!dev"] };
export default meta;

/**
 * A story that ends while a fade made in script is still running is checked at rest, not part-way
 * through (.storybook/script-animations.ts). This fade would take a minute: without that, the
 * contrast check reads secondary text at half strength and fails.
 */
export const ScriptedFadeAtRest: StoryObj = {
  render: () => (
    <p data-fading className="bg-surface p-ds-4 text-xs text-fg-secondary">
      Fading in
    </p>
  ),
  play: async ({ canvasElement }) => {
    const text = canvasElement.querySelector<HTMLElement>("[data-fading]");
    if (!text) throw new Error("No text");
    const fade = text.animate({ opacity: [0.5, 1] }, { duration: 60_000 });
    await expect(fade.playState).toBe("running");
    await expect(Number(getComputedStyle(text).opacity)).toBeLessThan(0.6);
  },
};
