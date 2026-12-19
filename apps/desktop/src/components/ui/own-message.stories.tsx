import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { BOT_PALETTES } from "@/team/bot-palette";
import { contrastRatio } from "@/theme/color-math";
import { OwnMessage } from "./own-message";

const meta: Meta = {
  title: "UI/Own message",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="w-[560px] max-w-full bg-surface p-ds-4 text-fg-primary">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

/** A computed colour (rgb, rgba or color(srgb …)) as red, green, blue and alpha, 0 to 255. */
function channels(css: string): [number, number, number, number] {
  const n = (css.match(/[\d.]+/g) ?? []).map(Number);
  const srgb = css.startsWith("color(");
  const [r = 0, g = 0, b = 0] = n.slice(0, 3).map((v) => (srgb ? v * 255 : v));
  return [r, g, b, n[3] ?? 1];
}
const hex = (rgb: number[]) =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** The bubble's text against its background, the background laid over the page's surface. */
async function readable(bubble: HTMLElement) {
  const style = getComputedStyle(bubble);
  const page = channels(
    getComputedStyle(bubble.closest(".bg-surface") ?? document.body).backgroundColor,
  );
  const [r, g, b, a] = channels(style.backgroundColor);
  const background = hex([r, g, b].map((v, i) => v * a + (page[i] ?? 0) * (1 - a)));
  const [tr, tg, tb, ta] = channels(style.color);
  const text = hex(
    [tr, tg, tb].map(
      (v, i) => v * ta + parseInt(background.slice(1 + i * 2, 3 + i * 2), 16) * (1 - ta),
    ),
  );
  const ratio = contrastRatio(text, background);
  await expect(`${bubble.textContent} ${ratio.toFixed(2)} ${ratio >= 4.5}`).toMatch(/ true$/);
}

/** Without a bot colour: the neutral bubble. */
export const Neutral: Story = {
  render: () => <OwnMessage>What is in review right now?</OwnMessage>,
  play: async ({ canvasElement }) => {
    const bubble = canvasElement.querySelector<HTMLElement>("[data-own-bubble]");
    if (!bubble) throw new Error("No bubble");
    await expect(bubble.hasAttribute("data-tinted")).toBe(false);
    await expect(getComputedStyle(bubble).borderTopLeftRadius).toBe("999px");
    await readable(bubble);
  },
};

/** In each bot colour: the tint keeps ink or white text at 4.5:1 or more, in both themes. */
export const EachBotColour: Story = {
  render: () => (
    <div className="flex flex-col gap-ds-2">
      {BOT_PALETTES.map((palette) => (
        <OwnMessage key={palette.id} tint={palette.rgb}>
          {palette.label}: what is in review right now?
        </OwnMessage>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const bubbles = [...canvasElement.querySelectorAll<HTMLElement>("[data-own-bubble]")];
    await expect(bubbles).toHaveLength(BOT_PALETTES.length);
    for (const bubble of bubbles) {
      await expect(getComputedStyle(bubble).borderTopLeftRadius).toBe("999px");
      await readable(bubble);
    }
  },
};

/** More than one line: the 16px radius with the speaker's corner (bottom right) at 8. */
export const MultiLine: Story = {
  render: () => (
    <OwnMessage tint={BOT_PALETTES[0]?.rgb}>
      Can you look at the checklist pull request, run the snapshot tests on your machine and tell me
      which screens changed since yesterday?
    </OwnMessage>
  ),
  play: async ({ canvasElement }) => {
    const bubble = canvasElement.querySelector<HTMLElement>("[data-own-bubble]");
    if (!bubble) throw new Error("No bubble");
    await waitFor(() => expect(bubble.dataset["lines"]).toBe("many"));
    const style = getComputedStyle(bubble);
    await expect(style.borderTopLeftRadius).toBe("16px");
    await expect(style.borderBottomRightRadius).toBe("8px");
    await readable(bubble);
  },
};
