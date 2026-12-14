import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { Button } from "./button";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { Progress } from "./progress";

const meta: Meta = { title: "UI/Popover", parameters: { layout: "centered" } };
export default meta;
type Story = StoryObj;

/** Closed: only its trigger. */
export const Closed: Story = {
  render: () => (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary">Context window</Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Context window">Hidden until opened.</PopoverContent>
    </Popover>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(document.querySelector("[data-slot=popover-content]")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Context window" }));
    await waitFor(() =>
      expect(document.querySelector("[data-slot=popover-content]")).not.toBeNull(),
    );
  },
};

/** Open: glass on the 16px radius with 12px padding, a title, a line and a meter. */
export const Open: Story = {
  render: () => (
    <div className="h-64">
      <Popover open>
        <PopoverTrigger asChild>
          <Button variant="secondary">Context window</Button>
        </PopoverTrigger>
        <PopoverContent side="bottom" aria-label="Context window">
          <p className="font-medium">Context window</p>
          <p className="mt-ds-1 text-fg-secondary">42% used, 116k of 272k tokens.</p>
          <Progress className="mt-ds-3" value={42} aria-label="Context used" />
        </PopoverContent>
      </Popover>
    </div>
  ),
  play: async () => {
    const content = await waitFor(() => {
      const element = document.querySelector<HTMLElement>("[data-slot=popover-content]");
      if (!element) throw new Error("Not open");
      return element;
    });
    const style = getComputedStyle(content);
    await expect(style.borderTopLeftRadius).toBe("16px");
    await expect(style.paddingTop).toBe("12px");
    await expect(style.backdropFilter).toContain("blur(32px)");
  },
};
