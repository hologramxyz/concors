import type { Meta, StoryObj } from "@storybook/react-vite";

import { ScrollArea } from "./scroll-area";

const meta: Meta = { title: "UI/Scroll area" };
export default meta;
type Story = StoryObj;

/** Scrolled part-way: the lines at the top and bottom edge fade over 12px instead of being cut. */
export const EdgeFade: Story = {
  render: () => (
    <ScrollArea
      tabIndex={0}
      aria-label="Messages"
      className="h-48 w-80 rounded-ds-lg bg-surface px-4 text-ds-14"
      ref={(node) => {
        if (node) node.scrollTop = 60;
      }}
    >
      {Array.from({ length: 20 }, (_, index) => (
        <p key={index} className="py-1">
          Message line {index + 1}
        </p>
      ))}
    </ScrollArea>
  ),
};
