import type { Meta, StoryObj } from "@storybook/react-vite";

import { SectionLabel } from "./section-label";

const meta: Meta = { title: "UI/Section label" };
export default meta;
type Story = StoryObj;

/** A label above a group, in place of a dividing line. */
export const Default: Story = {
  render: () => (
    <div className="flex w-64 flex-col gap-2 bg-surface p-3 text-[length:var(--text-ui)]">
      <SectionLabel>Workspaces</SectionLabel>
      <p className="px-2">Star Catcher</p>
      <p className="px-2">Release Notes</p>
    </div>
  ),
};
