import type { Meta, StoryObj } from "@storybook/react-vite";

import { Separator } from "./separator";

const meta: Meta = { title: "UI/Separator" };
export default meta;
type Story = StoryObj;

/** Spacing over lines: a separator keeps its place (and its role for assistive tech) but draws
 * nothing; the groups either side are told apart by the space. */
export const BetweenGroups: Story = {
  render: () => (
    <div className="flex w-64 flex-col gap-3 bg-surface p-3 text-[length:var(--text-ui)]">
      <p>Pin</p>
      <p>Fork chat</p>
      <Separator className="my-1" />
      <p className="text-status-danger">Delete</p>
    </div>
  ),
};
