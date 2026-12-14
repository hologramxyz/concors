import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Search } from "lucide-react";

import { Input } from "./input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./input-group";
import { Kbd, KbdGroup } from "./kbd";
import { Separator } from "./separator";
import { Textarea } from "./textarea";

const meta = {
  title: "UI/Fields",
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const TextInput: Story = {
  render: () => <Input aria-label="Machine name" placeholder="my-machine" />,
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: "Machine name" });
    await userEvent.type(input, "build-box");
    await expect(input).toHaveValue("build-box");
  },
};

/** Focused by a click: the outline steps up one shade, with no focus ring. */
export const FocusedInput: Story = {
  render: () => <Input aria-label="Machine name" placeholder="my-machine" />,
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: "Machine name" });
    await userEvent.click(input);
    await expect(input).toHaveFocus();
    await expect(input).not.toHaveAttribute("data-keyboard-focus");
  },
};

/** Focused from the keyboard (Tab): the full focus ring, ink in light and white in dark. */
export const KeyboardFocusedInput: Story = {
  render: () => <Input aria-label="Machine name" placeholder="my-machine" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab();
    const input = canvas.getByRole("textbox", { name: "Machine name" });
    await expect(input).toHaveFocus();
    await expect(input).toHaveAttribute("data-keyboard-focus");
    await expect(getComputedStyle(input).borderTopWidth).toBe("1px");
    await expect(getComputedStyle(input).boxShadow).toBe("none");
  },
};

/**
 * Every field keeps an outline of at least 3:1 on every surface it can sit on (design-system
 * contrast check: border-field). Cards, rows and panels keep no outline.
 */
export const OnEverySurface: Story = {
  render: () => (
    <div className="flex flex-col">
      {(["bg-canvas", "bg-surface", "bg-surface-raised"] as const).map((surface) => (
        <div key={surface} className={`flex flex-col gap-2 p-4 ${surface}`}>
          <Input aria-label={`Name on ${surface}`} placeholder="my-machine" />
          <InputGroup>
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput aria-label={`Search on ${surface}`} placeholder="Search" />
          </InputGroup>
          <Textarea aria-label={`Prompt on ${surface}`} placeholder="Ask the agent…" />
        </div>
      ))}
    </div>
  ),
  play: async ({ canvas }) => {
    const probe = document.createElement("span");
    probe.style.borderTop = "1px solid var(--ds-border-field)";
    document.body.append(probe);
    const outline = getComputedStyle(probe).borderTopColor;
    probe.remove();
    const fields = [
      ...canvas.getAllByRole("textbox", { name: /^(Name|Prompt) on / }),
      ...canvas
        .getAllByRole("textbox", { name: /^Search on / })
        .map((input) => input.closest("[data-slot=input-group]") as HTMLElement),
    ];
    await expect(fields).toHaveLength(9);
    for (const field of fields) {
      const style = getComputedStyle(field);
      await expect(style.borderTopWidth).toBe("1px");
      await expect(style.borderTopColor).toBe(outline);
      await expect(style.borderTopLeftRadius).toBe("8px");
    }
  },
};

/** Invalid and reached with Tab: the edge stays the 1px danger edge, with no ring. */
export const InvalidKeyboardFocus: Story = {
  render: () => <Input aria-label="Machine name" aria-invalid defaultValue="no spaces allowed" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab();
    const input = canvas.getByRole("textbox", { name: "Machine name" });
    await expect(input).toHaveAttribute("data-keyboard-focus");
    const probe = document.createElement("span");
    probe.style.color = "var(--ds-status-danger)";
    document.body.append(probe);
    const danger = getComputedStyle(probe).color;
    probe.remove();
    const style = getComputedStyle(input);
    await expect(style.borderTopColor).toBe(danger);
    await expect(style.borderTopWidth).toBe("1px");
    await expect(style.boxShadow).toBe("none");
  },
};

export const InvalidInput: Story = {
  render: () => <Input aria-label="Machine name" aria-invalid defaultValue="no spaces allowed" />,
};

export const DisabledInput: Story = {
  render: () => <Input aria-label="Machine name" disabled defaultValue="read only" />,
};

export const TextArea: Story = {
  render: () => <Textarea aria-label="Prompt" placeholder="Ask the agent…" />,
};

export const Keys: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <KbdGroup>
        <Kbd>⌘</Kbd>
        <Kbd>K</Kbd>
      </KbdGroup>
      <Separator orientation="vertical" className="h-4" />
      <Kbd>Esc</Kbd>
    </div>
  ),
};
