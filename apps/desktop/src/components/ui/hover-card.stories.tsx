import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, waitFor } from "storybook/test";

import { Button } from "./button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "./hover-card";

const meta: Meta = { title: "UI/Hover card" };
export default meta;
type Story = StoryObj;

/** A glass card on hover or focus: neutral frost over the page, solid with reduced transparency. */
export const Open: Story = {
  render: () => (
    <HoverCard openDelay={0} defaultOpen>
      <HoverCardTrigger asChild>
        <Button variant="link">Studio Mac</Button>
      </HoverCardTrigger>
      <HoverCardContent className="p-3 text-[length:var(--text-ui)]">
        <p className="font-medium">Studio Mac</p>
        <p className="text-fg-secondary">Two agents running.</p>
      </HoverCardContent>
    </HoverCard>
  ),
  play: async () => {
    await waitFor(() => expect(screen.getByText("Two agents running.")).toBeVisible());
  },
};
