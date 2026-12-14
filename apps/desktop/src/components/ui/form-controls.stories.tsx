import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect } from "storybook/test";

import { Checkbox, Radio, Select } from "./choice";
import { Switch } from "./switch";

const meta: Meta = {
  title: "UI/Form controls",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="flex w-[480px] flex-col gap-ds-4 bg-surface p-ds-4 text-ui text-fg-primary">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

function ToggleRow({ initial, disabled = false }: { initial: boolean; disabled?: boolean }) {
  const [on, setOn] = useState(initial);
  const label = `Notifications ${initial ? "on" : "off"}${disabled ? ", disabled" : ""}`;
  return (
    <label className="flex items-center justify-between gap-ds-4">
      <span>{label}</span>
      <Switch checked={on} onCheckedChange={setOn} disabled={disabled} aria-label={label} />
    </label>
  );
}

/** A switch: off, on, and disabled in each; ink on, tertiary off, never yellow. */
export const Switches: Story = {
  render: () => (
    <>
      <ToggleRow initial={false} />
      <ToggleRow initial />
      <ToggleRow initial={false} disabled />
      <ToggleRow initial disabled />
    </>
  ),
  play: async ({ canvas, userEvent }) => {
    const first = canvas.getByRole("switch", { name: "Notifications off" });
    await expect(first).toHaveAttribute("aria-checked", "false");
    await userEvent.click(first);
    await expect(first).toHaveAttribute("aria-checked", "true");
    await expect(first.getBoundingClientRect().height).toBe(16);
    await expect(first.getBoundingClientRect().width).toBe(28);
    await expect(canvas.getByRole("switch", { name: "Notifications on, disabled" })).toBeDisabled();
  },
};

/** Checkboxes: unchecked, checked, and disabled in each. */
export const Checkboxes: Story = {
  render: () => (
    <>
      {[
        ["Show finished chats", false, false],
        ["Group by status", true, false],
        ["Sync with the team", false, true],
        ["Keep a local copy", true, true],
      ].map(([label, checked, disabled]) => (
        <label key={String(label)} className="flex items-center gap-ds-2">
          <Checkbox defaultChecked={Boolean(checked)} disabled={Boolean(disabled)} />
          {label}
        </label>
      ))}
    </>
  ),
  play: async ({ canvas, userEvent }) => {
    const box = canvas.getByRole("checkbox", { name: "Show finished chats" });
    await userEvent.click(box);
    await expect(box).toBeChecked();
    await expect(box.getBoundingClientRect().width).toBe(16);
    await expect(canvas.getByRole("checkbox", { name: "Keep a local copy" })).toBeDisabled();
  },
};

/** Radios: one of a group, and a disabled choice. */
export const Radios: Story = {
  render: () => (
    <fieldset className="flex flex-col gap-ds-2">
      <legend className="mb-ds-2 font-medium">Corner style</legend>
      {["Square", "Slightly rounded", "Rounded"].map((label, index) => (
        <label key={label} className="flex items-center gap-ds-2">
          <Radio name="corners" defaultChecked={index === 1} disabled={index === 2} />
          {label}
        </label>
      ))}
    </fieldset>
  ),
  play: async ({ canvas, userEvent }) => {
    const square = canvas.getByRole("radio", { name: "Square" });
    await userEvent.click(square);
    await expect(square).toBeChecked();
    await expect(canvas.getByRole("radio", { name: "Slightly rounded" })).not.toBeChecked();
    await expect(canvas.getByRole("radio", { name: "Rounded" })).toBeDisabled();
  },
};

/** A select with the field's look: 28 tall, radius 8, the 1px field outline; and disabled. */
export const Selects: Story = {
  render: () => (
    <>
      <label className="flex items-center justify-between gap-ds-4">
        Sort processes
        <Select defaultValue="memory">
          <option value="memory">RAM usage</option>
          <option value="cpu">CPU usage</option>
        </Select>
      </label>
      <label className="flex items-center justify-between gap-ds-4">
        Node.js version
        <Select disabled defaultValue="lts">
          <option value="lts">LTS</option>
        </Select>
      </label>
    </>
  ),
  play: async ({ canvas }) => {
    const select = canvas.getByRole("combobox", { name: "Sort processes" });
    const style = getComputedStyle(select);
    await expect(select.getBoundingClientRect().height).toBe(28);
    await expect(style.borderTopLeftRadius).toBe("8px");
    await expect(style.borderTopWidth).toBe("1px");
    await expect(canvas.getByRole("combobox", { name: "Node.js version" })).toBeDisabled();
  },
};
