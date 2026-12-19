import type { Meta, StoryObj } from "@storybook/react-vite";

import { Button } from "./button";
import { ListGroup, ListRow } from "./list-row";
import { StatusMark } from "./status-mark";

const meta: Meta = { title: "UI/List row" };
export default meta;
type Story = StoryObj;

/**
 * Two groups set 24px apart under labels; no lines between rows. Actions on rows are secondary,
 * including the answer buttons on Needs-you rows: the view's one primary action lives elsewhere.
 */
export const Grouped: Story = {
  render: () => (
    <div className="w-[520px] bg-surface p-3">
      <ListGroup label="Needs you">
        <ListRow
          leading={<StatusMark status="needs-you" label="Needs you" />}
          title="Save system"
          meta="now"
          actions={<Button variant="secondary">Open chat</Button>}
        />
        <ListRow
          leading={<StatusMark status="needs-you" label="Needs you" />}
          title="Level select"
          meta="2m"
          actions={<Button variant="secondary">Blue</Button>}
        />
      </ListGroup>
      <ListGroup label="Working">
        <ListRow
          leading={<StatusMark status="working" label="Working" />}
          title="HUD polish"
          meta="now"
        />
      </ListGroup>
    </div>
  ),
};

/** Rows with an avatar: 52px tall, a 36px avatar, a medium title and a one-line preview. */
export const WithAvatar: Story = {
  render: () => (
    <div className="w-[520px] bg-surface p-3">
      <ListGroup label="Chats">
        {[
          ["S", "Save system", "Waiting for your answer on the save format", "now"],
          ["L", "Level select", "Picked a colour for the locked levels", "2m"],
          ["H", "HUD polish", "The snapshot tests pass again", "9m"],
        ].map(([initial, title, preview, meta]) => (
          <ListRow
            key={title}
            avatar={
              <span className="flex size-full items-center justify-center bg-fill-active text-sm font-medium">
                {initial}
              </span>
            }
            title={title}
            preview={preview}
            meta={meta}
          />
        ))}
      </ListGroup>
    </div>
  ),
};
