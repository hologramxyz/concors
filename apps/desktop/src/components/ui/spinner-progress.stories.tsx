import type { Meta, StoryObj } from "@storybook/react-vite";
import { LoaderCircle } from "lucide-react";
import { expect } from "storybook/test";

import { AgentLoadingIcon } from "@/agents/activity";
import { Progress } from "./progress";

const meta: Meta = { title: "UI/Spinner and progress", parameters: { layout: "padded" } };
export default meta;
type Story = StoryObj;

/** Spinners at the icon sizes: the agent's ring with its faint track, and lucide's loader. */
export const Spinners: Story = {
  render: () => (
    <div className="flex items-center gap-ds-4 bg-surface p-ds-4 text-fg-secondary">
      <AgentLoadingIcon className="size-ds-icon-xs" />
      <AgentLoadingIcon className="size-ds-icon-sm" />
      <AgentLoadingIcon className="size-ds-icon-md" />
      <LoaderCircle className="size-ds-icon-sm animate-spin motion-reduce:animate-none" />
      <LoaderCircle className="size-ds-icon-md animate-spin motion-reduce:animate-none" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const sizes = [...canvasElement.querySelectorAll("svg")].map(
      (svg) => svg.getBoundingClientRect().width,
    );
    await expect(sizes).toEqual([12, 14, 16, 14, 16]);
  },
};

/** Progress: empty, part-way, full, and in the warning and danger marks near and over a limit. */
export const Bars: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-ds-3 bg-surface p-ds-4">
      <Progress value={0} aria-label="Empty" />
      <Progress value={42} aria-label="Part-way" />
      <Progress value={100} aria-label="Full" />
      <Progress value={86} tone="warning" aria-label="Near the limit" />
      <Progress value={100} tone="danger" aria-label="Over the limit" />
    </div>
  ),
  play: async ({ canvas }) => {
    const bar = canvas.getByRole("progressbar", { name: "Part-way" });
    await expect(bar).toHaveAttribute("aria-valuenow", "42");
    await expect(bar.getBoundingClientRect().height).toBe(4);
    const fill = bar.querySelector<HTMLElement>("[data-slot=progress-fill]");
    await expect(
      Math.round(
        ((fill?.getBoundingClientRect().width ?? 0) / bar.getBoundingClientRect().width) * 100,
      ),
    ).toBe(42);
  },
};
