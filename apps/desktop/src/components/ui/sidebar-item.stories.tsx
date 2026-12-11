import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bot, Clock, LayoutList, Webhook } from "lucide-react";

import { CountMark } from "./count-mark";
import { SidebarItem } from "./sidebar-item";

const meta: Meta = { title: "UI/Sidebar item" };
export default meta;
type Story = StoryObj;

/** Rows as the sidebar shows them: one selected (ink, or a lighter grey in dark), one with a count. */
export const Rows: Story = {
  render: () => (
    <nav aria-label="Example sidebar" className="flex w-56 flex-col gap-0.5 bg-canvas p-2">
      <SidebarItem icon={<LayoutList aria-hidden="true" />} label="Overview" selected />
      <SidebarItem
        icon={<Bot aria-hidden="true" />}
        label="Supervisor"
        trailing={<CountMark count={3} tone="needs-you" label="need you" />}
      />
      <SidebarItem icon={<Clock aria-hidden="true" />} label="Schedules" />
      <SidebarItem icon={<Webhook aria-hidden="true" />} label="Webhooks" disabled />
    </nav>
  ),
};

/** The selected row with its count: the yellow count stays readable on the ink pill. */
export const SelectedWithCount: Story = {
  render: () => (
    <div className="w-56 bg-canvas p-2">
      <SidebarItem
        icon={<Bot aria-hidden="true" />}
        label="Supervisor"
        selected
        trailing={<CountMark count={12} tone="needs-you" label="need you" />}
      />
    </div>
  ),
};
