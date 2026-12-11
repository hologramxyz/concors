import type { Meta, StoryObj } from "@storybook/react-vite";

import { Skeleton } from "./skeleton";

const meta: Meta = { title: "UI/Skeleton" };
export default meta;
type Story = StoryObj;

/** Placeholders in the shape of a card while it loads (still under reduced motion). */
export const Card: Story = {
  render: () => (
    <div className="flex w-72 flex-col gap-2 rounded-ds-lg bg-surface-raised p-4">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-3 w-56" />
    </div>
  ),
};
