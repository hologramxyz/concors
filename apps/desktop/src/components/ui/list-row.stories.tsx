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
