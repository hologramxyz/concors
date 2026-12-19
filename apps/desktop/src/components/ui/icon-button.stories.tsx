import type { Meta, StoryObj } from "@storybook/react-vite";
import { Copy, Plus, Search, Star, Trash2 } from "lucide-react";
import { expect } from "storybook/test";

import { Button } from "./button";
import { ControlTooltip } from "@/agents/control-tooltip";

const meta: Meta = { title: "UI/Icon button", parameters: { layout: "padded" } };
export default meta;
type Story = StoryObj;

const SIZES = [
  ["icon-sm", 24, 14],
  ["icon", 28, 16],
  ["icon-lg", 32, 16],
  ["icon-xl", 40, 20],
] as const;
const VARIANTS = ["ghost", "secondary", "outline", "default", "destructive"] as const;

/** Every size in every variant: squares of the button heights, a pill unless corners are square. */
export const SizesAndVariants: Story = {
  render: () => (
    <div className="flex flex-col gap-ds-2 bg-surface p-ds-4">
      {VARIANTS.map((variant) => (
        <div key={variant} className="flex items-center gap-ds-2">
          {SIZES.map(([size]) => (
            <Button
              key={size}
              size={size}
              variant={variant}
              aria-label={`Add (${variant}, ${size})`}
            >
              <Plus />
            </Button>
          ))}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const [size, side, icon] of SIZES)
      for (const button of canvasElement.querySelectorAll<HTMLElement>(`[data-size="${size}"]`)) {
        const box = button.getBoundingClientRect();
        await expect(`${size} ${box.width}x${box.height}`).toBe(`${size} ${side}x${side}`);
        await expect(button.querySelector("svg")?.getBoundingClientRect().width).toBe(icon);
      }
  },
};

/** States: rest, pressed (aria-pressed), disabled, and with its tooltip naming it. */
export const States: Story = {
  render: () => (
    <div className="flex items-center gap-ds-2 bg-surface p-ds-4">
      <Button size="icon-sm" variant="ghost" aria-label="Search conversation">
        <Search />
      </Button>
      <Button size="icon-sm" variant="secondary" aria-label="Star conversation" aria-pressed>
        <Star className="fill-current" />
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="Copy" disabled>
        <Copy />
      </Button>
      <ControlTooltip text="Delete">
        <Button size="icon-sm" variant="ghost" aria-label="Delete">
          <Trash2 />
        </Button>
      </ControlTooltip>
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Star conversation" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(canvas.getByRole("button", { name: "Copy" })).toBeDisabled();
  },
};
