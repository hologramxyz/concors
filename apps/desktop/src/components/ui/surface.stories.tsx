import type { Meta, StoryObj } from "@storybook/react-vite";

import { Button } from "./button";
import { SectionLabel } from "./section-label";
import { Card, Surface } from "./surface";

const meta: Meta = { title: "UI/Surface and Card" };
export default meta;
type Story = StoryObj;

/** The four tones, from the window's canvas up. Depth is tone, never a border or a shadow. */
export const Tones: Story = {
  render: () => (
    <Surface tone="canvas" padding="lg" className="flex gap-3">
      {(["surface", "raised", "sunken"] as const).map((tone) => (
        <Surface key={tone} tone={tone} padding="lg" className="w-40 text-[length:var(--text-ui)]">
          {tone}
        </Surface>
      ))}
    </Surface>
  ),
};

/**
 * A card is one surface: what is inside is grouped by space and a label, never by a nested box.
 * Its actions are secondary; the view's one primary action is not on a card.
 */
export const CardOnSurface: Story = {
  render: () => (
    <Surface padding="lg" className="w-96">
      <Card>
        <SectionLabel className="px-0">Machine</SectionLabel>
        <p className="text-sm font-medium">Studio Mac</p>
        <p className="text-[length:var(--text-ui)] text-fg-secondary">
          Two agents running, one waiting for you.
        </p>
        <div className="mt-2 flex gap-2">
          <Button variant="secondary">Open</Button>
          <Button variant="secondary">Rename</Button>
        </div>
      </Card>
    </Surface>
  ),
};
