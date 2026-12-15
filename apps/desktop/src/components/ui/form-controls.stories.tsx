import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, waitFor, within } from "storybook/test";

import { Checkbox, Radio } from "./choice";
import { Select, SelectOption } from "./select";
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

/** A switch: off is a grey track with the knob on the left, on the ink track with it on the right. */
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
    const off = canvas.getByRole("switch", { name: "Notifications off" });
    const on = canvas.getByRole("switch", { name: "Notifications on" });
    const look = (control: HTMLElement) => {
      const track = control.querySelector("[data-switch-track]") as HTMLElement;
      const knob = track.querySelector("[data-slot=switch-knob]") as HTMLElement;
      const box = track.getBoundingClientRect();
      const dot = knob.getBoundingClientRect();
      return {
        track: getComputedStyle(track).backgroundColor,
        knob: getComputedStyle(knob).backgroundColor,
        left: Math.round(dot.left - box.left),
        right: Math.round(box.right - dot.right),
      };
    };
    // Off and on differ in track, knob colour and knob side.
    const offLook = look(off);
    const onLook = look(on);
    await expect(offLook.track).not.toBe(onLook.track);
    await expect(offLook.knob).not.toBe(onLook.knob);
    await expect(offLook.left).toBe(2);
    await expect(onLook.right).toBe(2);
    await expect(off.getBoundingClientRect().height).toBe(16);
    await expect(off.getBoundingClientRect().width).toBe(28);
    // A click turns it on: it then looks like the on switch; a second click turns it back.
    await expect(off).toHaveAttribute("aria-checked", "false");
    await userEvent.click(off);
    await expect(off).toHaveAttribute("aria-checked", "true");
    await new Promise((done) => setTimeout(done, 300));
    await expect(look(off)).toEqual(onLook);
    await userEvent.click(off);
    await expect(off).toHaveAttribute("aria-checked", "false");
    const disabled = canvas.getByRole("switch", { name: "Notifications on, disabled" });
    await expect(disabled).toBeDisabled();
    await expect(getComputedStyle(disabled).opacity).toBe("0.4");
  },
};

/** The field outline's colour as a border computes it. */
function fieldOutline() {
  const probe = document.createElement("span");
  probe.style.border = "1px solid var(--ds-border-field)";
  document.body.append(probe);
  const colour = getComputedStyle(probe).borderTopColor;
  probe.remove();
  return colour;
}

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
    // Unchecked, the edge is the field outline (3:1), 1px.
    const unchecked = canvas.getByRole("checkbox", { name: "Group by status" });
    await userEvent.click(unchecked);
    await expect(unchecked).not.toBeChecked();
    const outline = fieldOutline();
    await new Promise((done) => setTimeout(done, 300));
    await expect(getComputedStyle(unchecked).borderTopColor).toBe(outline);
    await expect(getComputedStyle(unchecked).borderTopWidth).toBe("1px");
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
    const outline = fieldOutline();
    await new Promise((done) => setTimeout(done, 300));
    const off = canvas.getByRole("radio", { name: "Slightly rounded" });
    await expect(getComputedStyle(off).borderTopColor).toBe(outline);
  },
};

function SortSelect() {
  const [sort, setSort] = useState("memory");
  return (
    <Select aria-label="Sort processes" value={sort} onValueChange={setSort}>
      <SelectOption value="memory">RAM usage</SelectOption>
      <SelectOption value="cpu">CPU usage</SelectOption>
      <SelectOption value="name">Name</SelectOption>
    </Select>
  );
}

/**
 * A select: the field's look (28 tall, radius 8, the 1px field outline) with a 14px chevron, its
 * options in the dropdown menu. The keyboard opens it, moves and picks; and disabled.
 */
export const Selects: Story = {
  render: () => (
    <>
      <div className="flex items-center justify-between gap-ds-4">
        Sort processes
        <SortSelect />
      </div>
      <div className="flex items-center justify-between gap-ds-4">
        Node.js version
        <Select aria-label="Node.js version" disabled defaultValue="lts">
          <SelectOption value="lts">LTS</SelectOption>
        </Select>
      </div>
    </>
  ),
  play: async ({ canvas, userEvent }) => {
    const select = canvas.getByRole("combobox", { name: "Sort processes" });
    const style = getComputedStyle(select);
    await expect(select.getBoundingClientRect().height).toBe(28);
    await expect(style.borderTopLeftRadius).toBe("8px");
    await expect(style.borderTopWidth).toBe("1px");
    await expect(select.querySelector("svg")?.getBoundingClientRect().width).toBe(14);
    await expect(canvas.getByRole("combobox", { name: "Node.js version" })).toBeDisabled();
    // The keyboard: focus, open with the down arrow, move down, pick with Enter.
    select.focus();
    await userEvent.keyboard("{ArrowDown}");
    const list = await within(document.body).findByRole("listbox");
    await waitFor(() => expect(list).toBeVisible());
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(select).toHaveTextContent("CPU usage");
    // Closed, the page is no longer hidden from screen readers.
    await waitFor(() => expect(document.querySelector("[data-aria-hidden]")).toBeNull());
  },
};

/**
 * The select open: its options in the menu's glass panel, the chosen one checked. An open select
 * hides the rest of the page from screen readers, as a native one does; axe flags that once the
 * list stays open, so that one rule is off here.
 */
export const SelectOpen: Story = {
  parameters: { a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } } },
  render: () => (
    <div className="h-48">
      <Select aria-label="Sort processes" defaultValue="memory" defaultOpen>
        <SelectOption value="memory">RAM usage</SelectOption>
        <SelectOption value="cpu">CPU usage</SelectOption>
        <SelectOption value="name">Name</SelectOption>
      </Select>
    </div>
  ),
  play: async () => {
    const list = await within(document.body).findByRole("listbox");
    await expect(within(list).getByRole("option", { name: "RAM usage" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  },
};
