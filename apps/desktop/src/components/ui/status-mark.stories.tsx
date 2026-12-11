import type { Meta, StoryObj } from "@storybook/react-vite";

import { StatusMark, type Status } from "./status-mark";

const meta: Meta = { title: "UI/Status mark" };
export default meta;
type Story = StoryObj;

const STATUSES: Status[] = ["working", "needs-you", "ready", "done", "failed"];

/** Every status, as a dot and as a square; working breathes (still under reduced motion). */
export const All: Story = {
  render: () => (
    <div className="flex flex-col gap-2 bg-surface p-4 text-[length:var(--text-ui)]">
      {STATUSES.map((status) => (
        <div key={status} className="flex items-center gap-3">
          <StatusMark status={status} label={status} />
          <StatusMark status={status} shape="square" label={`${status}, square`} />
          <span className="text-fg-secondary">{status}</span>
        </div>
      ))}
    </div>
  ),
};
