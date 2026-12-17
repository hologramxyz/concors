import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { ShortcutKeys } from "@/shortcuts/shortcut-keys";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "./command";

const meta: Meta = { title: "UI/Command" };
export default meta;
type Story = StoryObj;

// Groups are set apart by the menus' divider, drawn by the group itself: CommandSeparator inside the
// list fails axe's aria-required-children (a separator is not allowed in a listbox).
const Example = () => (
  <Command className="w-96 rounded-ds-lg ds-floating p-2">
    <CommandInput placeholder="Search chats and commands" />
    <CommandList>
      <CommandEmpty title="No matches" />
      <CommandGroup heading="Chats">
        <CommandItem>Game QA</CommandItem>
        <CommandItem>Release editor</CommandItem>
      </CommandGroup>
      <CommandGroup heading="Commands">
        <CommandItem>
          New chat
          <CommandShortcut>
            <ShortcutKeys text="⌘N" />
          </CommandShortcut>
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </Command>
);

export const Default: Story = {
  render: () => <Example />,
  play: async ({ canvas }) => {
    // Items match menu items: 32px, a 20px line with 6px above and below.
    for (const item of canvas.getAllByRole("option"))
      await expect((item as HTMLElement).offsetHeight).toBe(32);
  },
};

/** Typing filters; arrow keys select. */
export const Filtered: Story = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("combobox"), "rel");
    await expect(canvas.getByRole("option", { name: "Release editor" })).toBeVisible();
    await expect(canvas.queryByRole("option", { name: "Game QA" })).toBeNull();
  },
};

/**
 * No match. Known defect, kept visible rather than hidden: cmdk leaves the listbox with no
 * options, which axe reports (aria-required-children); listed in the polish to-do
 * (docs/design-system/audit.md). Only that rule is off, for this story only.
 */
export const Empty: Story = {
  parameters: {
    a11y: { config: { rules: [{ id: "aria-required-children", enabled: false }] } },
  },
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("combobox"), "zzz");
    await expect(canvas.getByText("No matches")).toBeVisible();
  },
};
