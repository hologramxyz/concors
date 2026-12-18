import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChevronDown, GitMerge, Pencil, Plus, Trash2 } from "lucide-react";
import { expect } from "storybook/test";

import { Button } from "./button";
import { SplitButton, SplitButtonAction, SplitButtonMenu } from "./split-button";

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

const SPLITS = [
  { variant: "default", size: "xl", label: "Create a tab", Icon: Plus },
  { variant: "secondary", size: "md", label: "Merge", Icon: GitMerge },
] as const;
const STATES = [
  { name: "ready", action: false, menu: false },
  { name: "action off", action: true, menu: false },
  { name: "off", action: true, menu: true },
] as const;

/**
 * A split button, as the empty project's Create a tab and Pull requests' Merge: the action and its
 * menu share one height and one fill and read as one pill, with a quiet line short of its edges where
 * they meet. With only the action off, its label fades and the fill stays.
 */
export const Split: Story = {
  render: () => (
    <div className="flex flex-col gap-ds-4 bg-surface p-ds-4">
      {SPLITS.map(({ variant, size, label, Icon }) => (
        <div key={variant} className="flex items-center gap-ds-4">
          {STATES.map((state) => (
            <SplitButton
              key={state.name}
              data-split={`${variant} ${state.name}`}
              variant={variant}
              size={size}
            >
              <SplitButtonAction disabled={state.action}>
                <Icon />
                {label}
              </SplitButtonAction>
              <SplitButtonMenu
                aria-label={`${label} options (${state.name})`}
                disabled={state.menu}
              >
                <ChevronDown />
              </SplitButtonMenu>
            </SplitButton>
          ))}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const split of canvasElement.querySelectorAll("[data-split]")) {
      const [action, menu] = [...split.querySelectorAll<HTMLElement>("[data-slot=button]")];
      if (!action || !menu) throw new Error("A split button has two halves");
      const [a, m] = [getComputedStyle(action), getComputedStyle(menu)];
      const [left, right] = [action.getBoundingClientRect(), menu.getBoundingClientRect()];
      await expect(left.height).toBe(right.height);
      // One shape: no gap, no edge where they meet, and one shade.
      await expect(right.left).toBe(left.right);
      await expect([a.borderRightWidth, m.borderLeftWidth]).toEqual(["0px", "0px"]);
      await expect([a.borderTopRightRadius, m.borderTopLeftRadius]).toEqual(["0px", "0px"]);
      await expect([a.backgroundColor, a.opacity]).toEqual([m.backgroundColor, m.opacity]);
      // The line is 1px and stops short of the top and bottom.
      const line = getComputedStyle(menu, "::before");
      await expect(line.width).toBe("1px");
      await expect(parseFloat(line.height)).toBeLessThan(right.height * 0.6);
    }
  },
};
