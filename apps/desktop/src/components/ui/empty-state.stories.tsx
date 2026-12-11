import type { Meta, StoryObj } from "@storybook/react-vite";
import { Inbox } from "lucide-react";

import { Button } from "./button";
import { EmptyState } from "./empty-state";

const meta: Meta = { title: "UI/Empty state" };
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div className="w-96 bg-surface">
      <EmptyState
        icon={<Inbox aria-hidden="true" />}
        title="Nothing finished yet"
        description="Finished chats show up here."
        action={<Button variant="outline">Start a chat</Button>}
      />
    </div>
  ),
};

export const TitleOnly: Story = {
  render: () => (
    <div className="w-96 bg-surface">
      <EmptyState title="No previews detected." />
    </div>
  ),
};
