import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChevronDown, GitMerge, Pencil, Trash2 } from "lucide-react";
import { expect } from "storybook/test";

import { Button } from "./button";

const meta: Meta = { title: "UI/Button group", parameters: { layout: "padded" } };
export default meta;
type Story = StoryObj;

/** Related actions side by side, 8 apart; at most one primary. */
export const Group: Story = {
  render: () => (
    <div
      role="group"
      aria-label="Task actions"
      className="flex items-center gap-ds-related bg-surface p-ds-4"
    >
      <Button size="md">Save</Button>
      <Button size="md" variant="secondary">
        <Pencil />
        Edit
      </Button>
      <Button size="md" variant="ghost">
        <Trash2 />
        Delete
      </Button>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const buttons = [...canvasElement.querySelectorAll<HTMLElement>("[data-slot=button]")];
    for (let i = 1; i < buttons.length; i++)
      await expect(
        Math.round(
          (buttons[i]?.getBoundingClientRect().left ?? 0) -
            (buttons[i - 1]?.getBoundingClientRect().right ?? 0),
        ),
      ).toBe(8);
    await expect(canvasElement.querySelectorAll('[data-variant="default"]')).toHaveLength(1);
  },
};

/**
 * A split button, as Pull requests' Merge: the action and its menu share one height and read as
 * one pill, the inner corners square where the halves meet. Disabled halves stay together.
 */
export const Split: Story = {
  render: () => (
    <div className="flex flex-col gap-ds-4 bg-surface p-ds-4">
      {[false, true].map((disabled) => (
        <div key={String(disabled)} className="flex shrink-0 items-stretch" data-split="">
          <Button variant="outline" className="rounded-r-none" disabled={disabled}>
            <GitMerge />
            Merge
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="-ml-px h-auto w-7 rounded-l-none"
            aria-label={disabled ? "More actions (disabled)" : "More actions"}
            disabled={disabled}
          >
            <ChevronDown />
          </Button>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const split = canvasElement.querySelector("[data-split]");
    const [action, menu] = [...(split?.querySelectorAll<HTMLElement>("[data-slot=button]") ?? [])];
    await expect(action?.getBoundingClientRect().height).toBe(menu?.getBoundingClientRect().height);
    await expect(getComputedStyle(action as HTMLElement).borderTopRightRadius).toBe("0px");
    await expect(getComputedStyle(menu as HTMLElement).borderTopLeftRadius).toBe("0px");
  },
};
