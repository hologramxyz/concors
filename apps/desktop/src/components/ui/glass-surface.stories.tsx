import type { Meta, StoryObj } from "@storybook/react-vite";

import { GlassSurface } from "./glass-surface";

const meta: Meta = { title: "UI/Glass surface" };
export default meta;
type Story = StoryObj;

/** Glass over moving content: neutral, frosted, a light inner edge and one ambient shadow. */
export const OverContent: Story = {
  render: () => (
    <div className="relative w-96 rounded-ds-lg bg-surface p-4 text-[length:var(--text-ui)] text-fg-secondary">
      {Array.from({ length: 6 }, (_, index) => (
        <p key={index}>Line {index + 1} of the page underneath, scrolling past.</p>
      ))}
      <GlassSurface className="absolute inset-x-6 top-8 p-4 text-[length:var(--text-ui)]">
        A menu, a popover or a toast sits here.
      </GlassSurface>
    </div>
  ),
};
