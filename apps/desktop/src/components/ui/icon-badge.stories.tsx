import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { ProviderIcon } from "@/agents/provider-icon";
import { IconBadge } from "./icon-badge";

const meta: Meta = { title: "UI/Icon badge" };
export default meta;
type Story = StoryObj;

const MEANINGS = [
  ["Needs you", "bg-attention-mark"],
  ["Failed", "bg-status-danger-mark"],
  ["Something new", "bg-primary"],
] as const;

/** The dot on a provider mark: 6px in its meaning's colour, with a 2px ring of the surface. */
export const OnProviderMarks: Story = {
  render: () => (
    <div className="flex flex-col gap-2 bg-(--ds-composer-bg) p-4 text-ui">
      {MEANINGS.map(([meaning, color]) => (
        <div key={meaning} className="flex items-center gap-3">
          <span data-mark="" className="relative flex text-fg-secondary">
            <ProviderIcon provider="claude" />
            <IconBadge color={color} surface="bg-(--ds-composer-bg)" />
          </span>
          {meaning}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const mark of canvasElement.querySelectorAll("[data-mark]")) {
      const icon = mark.querySelector("svg")?.getBoundingClientRect();
      const ring = mark.querySelector("[data-icon-badge]")?.getBoundingClientRect();
      const dot = mark.querySelector("[data-icon-badge] > span")?.getBoundingClientRect();
      if (!icon || !ring || !dot) throw new Error("No badge to measure");
      await expect([icon.width, ring.width, dot.width]).toEqual([16, 10, 6]);
      await expect([dot.left - ring.left, dot.top - ring.top]).toEqual([2, 2]);
      // On the corner: the dot's middle is within 1px of it, inside the mark.
      await expect([dot.right - icon.right, icon.top - dot.top]).toEqual([2, 2]);
    }
  },
};
