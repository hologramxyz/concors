import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bot, Clock, LayoutList, Webhook } from "lucide-react";
import { expect } from "storybook/test";

import { CountMark } from "./count-mark";
import { SidebarItem } from "./sidebar-item";

const meta: Meta = { title: "UI/Sidebar item" };
export default meta;
type Story = StoryObj;

/**
 * Rows as the sidebar shows them: one selected (an ink fill in light, a quiet grey fill one step
 * above hover in dark, white text in both), one with a count. Rows are 36px at radius 8, never a
 * pill.
 */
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

/** The selected row with its count: the yellow count stays readable on the ink fill. */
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

/** Resolves a colour token the way the browser paints it. */
function paint(token: string) {
  const probe = document.createElement("span");
  probe.style.backgroundColor = `var(${token})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
}

/**
 * The selected row next to a hovered one: the selected row keeps its fill and its white text on
 * hover, and a hovered row's fill is fainter, never the selected one.
 */
export const SelectedAndHovered: Story = {
  render: () => (
    <nav aria-label="Example sidebar" className="flex w-56 flex-col gap-0.5 bg-canvas p-2">
      <SidebarItem icon={<LayoutList aria-hidden="true" />} label="Tasks" selected />
      <SidebarItem icon={<Clock aria-hidden="true" />} label="Artifacts" />
    </nav>
  ),
  play: async ({ canvas }) => {
    const selected = canvas.getByRole("button", { name: "Tasks" });
    const plain = canvas.getByRole("button", { name: "Artifacts" });
    const fill = paint("--ds-sidebar-row-selected");
    await expect(getComputedStyle(selected).backgroundColor).toBe(fill);
    await expect(getComputedStyle(selected).borderTopLeftRadius).toBe("8px");
    await expect(getComputedStyle(selected).color).toBe(paint("--ds-sidebar-row-selected-text"));
    // Hover fills only rows that are not selected (contrast.ts measures the step between them).
    await expect(selected.className).not.toMatch(/hover:bg-/);
    await expect(plain.className).toMatch(/hover:bg-sidebar-row-hover/);
    await expect(getComputedStyle(plain).backgroundColor).not.toBe(fill);
  },
};
