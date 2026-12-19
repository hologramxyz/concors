import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { Search } from "lucide-react";

import { Input } from "./input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./input-group";
import { Kbd } from "./kbd";
import type { ShortcutStroke } from "@concors/client-core";
import { ShortcutKeys } from "@/shortcuts/shortcut-keys";
import { Select, SelectOption } from "./select";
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

/** Focused by a click: the full-ink edge (white in dark), with no ring or glow. */
export const FocusedInput: Story = {
  render: () => <Input aria-label="Machine name" placeholder="my-machine" />,
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: "Machine name" });
    await userEvent.click(input);
    await expect(input).toHaveFocus();
    await expect(input).not.toHaveAttribute("data-keyboard-focus");
    await focusEdge(input);
    await expect(getComputedStyle(input).boxShadow).toBe("none");
  },
};

/** Focused from the keyboard (Tab): the same full-ink edge, ink in light and white in dark. */
export const KeyboardFocusedInput: Story = {
  render: () => <Input aria-label="Machine name" placeholder="my-machine" />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab();
    const input = canvas.getByRole("textbox", { name: "Machine name" });
    await expect(input).toHaveFocus();
    await expect(input).toHaveAttribute("data-keyboard-focus");
    await expect(getComputedStyle(input).borderTopWidth).toBe("1px");
    await focusEdge(input);
    await expect(getComputedStyle(input).boxShadow).toBe("none");
  },
};

/** A CSS colour as the browser computes it. */
function colour(value: string) {
  const probe = document.createElement("span");
  probe.style.color = value;
  document.body.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  return computed;
}

/** Waits out the edge's hover-speed transition, then expects full ink. */
async function focusEdge(field: HTMLElement) {
  // Read first: a probe added inside waitFor would set it off again, without end.
  const ink = colour("var(--ds-focus-ring)");
  await waitFor(() => expect(getComputedStyle(field).borderTopColor).toBe(ink));
}

const SURFACES = [
  { name: "Page", outer: "bg-surface", inner: "" },
  { name: "Card", outer: "bg-surface", inner: "rounded-ds-lg bg-surface-raised p-ds-4" },
  { name: "Dialog", outer: "bg-canvas", inner: "rounded-ds-xl ds-floating p-ds-4" },
  { name: "Popover", outer: "bg-surface", inner: "rounded-ds-lg ds-glass p-ds-3" },
] as const;

// Hover and focus are drawn with their own classes here, so every state shows at once; the play
// function and the browser spec check the real focus and pointer.
const STATES = [
  { name: "Rest", props: {} },
  { name: "Hover", props: { className: "border-border-hover" } },
  { name: "Focus", props: { className: "border-focus" } },
  { name: "Error", props: { "aria-invalid": true, defaultValue: "no spaces allowed" } },
  { name: "Disabled", props: { disabled: true, defaultValue: "read only" } },
] as const;

/**
 * A field is marked by its fill, a step above the surface it sits on, inside a faint 1px edge;
 * the pointer steps the edge up, focus makes it full ink, an invalid field keeps the danger edge,
 * disabled is 40%. The same on the page, a card, a dialog and a popover (design-system contrast
 * check: the fill against every surface, the focus edge at 3:1).
 */
export const States: Story = {
  render: () => (
    <div className="flex flex-col">
      {SURFACES.map((surface) => (
        <div key={surface.name} className={`p-ds-4 ${surface.outer}`} data-surface={surface.name}>
          <div className={`flex flex-col gap-ds-3 ${surface.inner}`}>
            <span className="text-sm font-medium">{surface.name}</span>
            <div className="grid grid-cols-5 gap-ds-3">
              {STATES.map((state) => (
                <div key={state.name} className="flex min-w-0 flex-col gap-ds-1">
                  <span className="text-xs text-fg-secondary">{state.name}</span>
                  <Input
                    aria-label={`${state.name} on ${surface.name}`}
                    placeholder="my-machine"
                    {...state.props}
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-[1fr_auto] gap-ds-3">
              <InputGroup>
                <InputGroupAddon>
                  <Search aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput aria-label={`Search on ${surface.name}`} placeholder="Search" />
              </InputGroup>
              <Select aria-label={`Sort on ${surface.name}`} defaultValue="memory">
                <SelectOption value="memory">RAM usage</SelectOption>
                <SelectOption value="cpu">CPU usage</SelectOption>
              </Select>
            </div>
            <Textarea aria-label={`Prompt on ${surface.name}`} placeholder="Ask the agent…" />
          </div>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    const rest = colour("var(--ds-border-default)");
    // The field's own fill; the contrast check measures it against each surface.
    const probe = document.createElement("span");
    probe.style.backgroundColor = "var(--ds-fill-control)";
    document.body.append(probe);
    const fill = getComputedStyle(probe).backgroundColor;
    probe.remove();
    for (const surface of SURFACES) {
      const at = (state: string) =>
        canvas.getByRole("textbox", { name: `${state} on ${surface.name}` });
      const fields = [
        at("Rest"),
        canvas.getByRole("textbox", { name: `Prompt on ${surface.name}` }),
        canvas.getByRole("combobox", { name: `Sort on ${surface.name}` }),
        canvas
          .getByRole("textbox", { name: `Search on ${surface.name}` })
          .closest("[data-slot=input-group]") as HTMLElement,
      ];
      for (const field of fields) {
        const style = getComputedStyle(field);
        await expect(style.borderTopWidth).toBe("1px");
        await expect(style.borderTopColor).toBe(rest);
        await expect(style.backgroundColor).toBe(fill);
        await expect(style.borderTopLeftRadius).toBe("8px");
        await expect(style.boxShadow).toBe("none");
      }
      await expect(getComputedStyle(at("Hover")).borderTopColor).toBe(
        colour("var(--ds-border-hover)"),
      );
      await expect(getComputedStyle(at("Focus")).borderTopColor).toBe(
        colour("var(--ds-focus-ring)"),
      );
      await expect(getComputedStyle(at("Error")).borderTopColor).toBe(
        colour("var(--ds-status-danger)"),
      );
      await expect(getComputedStyle(at("Disabled")).opacity).toBe("0.4");
    }
    // A real click focus on the card: the full-ink edge, no ring.
    const onCard = canvas.getByRole("textbox", { name: "Rest on Card" });
    await userEvent.click(onCard);
    await focusEdge(onCard);
    await expect(getComputedStyle(onCard).boxShadow).toBe("none");
    onCard.blur();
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

const ALL_MODIFIERS: ShortcutStroke = { key: "n", modifiers: ["Meta", "Shift", "Alt", "Control"] };

/** Modifiers are icons in the Mac's order, as tall as the letter: 12, and 14 in Settings. */
export const Keys: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <ShortcutKeys strokes={[{ key: "k", modifiers: ["Meta"] }]} mac />
      <ShortcutKeys strokes={[ALL_MODIFIERS]} mac />
      <ShortcutKeys strokes={[ALL_MODIFIERS]} mac size="md" />
      <ShortcutKeys strokes={[ALL_MODIFIERS]} mac={false} />
      <Separator orientation="vertical" className="h-4" />
      <Kbd>Esc</Kbd>
    </div>
  ),
};
