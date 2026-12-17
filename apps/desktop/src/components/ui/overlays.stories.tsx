import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import { MenuShortcutKeys } from "@/shortcuts/shortcut-keys";

import { Button } from "./button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

interface Args {
  onConfirm: () => void;
  onRename: () => void;
}

const meta: Meta<Args> = {
  title: "UI/Overlays",
  args: { onConfirm: fn(), onRename: fn() },
};

export default meta;
type Story = StoryObj<Args>;

// Overlays render in a portal outside the story's canvas, so they are found through `screen`.

export const ConfirmDialog: Story = {
  render: ({ onConfirm }) => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="destructive">Delete machine</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this machine?</DialogTitle>
          <DialogDescription>Its agents stop and its files are removed.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <p className="text-sm">This cannot be undone.</p>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive" onClick={onConfirm}>
              Delete
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Delete machine" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete this machine?" });
    // It fades in; checking at once would catch it mid-animation.
    await waitFor(() => expect(dialog).toBeVisible());

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(args.onConfirm).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole("button", { name: "Delete machine" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await expect(args.onConfirm).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
};

const ActionsMenu = ({ onRename, modal = true }: { onRename: () => void; modal?: boolean }) => (
  <DropdownMenu modal={modal}>
    <DropdownMenuTrigger asChild>
      <Button variant="outline">Actions</Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent>
      <DropdownMenuLabel>Chat</DropdownMenuLabel>
      <DropdownMenuItem onSelect={onRename}>
        Rename
        <MenuShortcutKeys text="⌘R" />
      </DropdownMenuItem>
      <DropdownMenuItem disabled>Archive</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>Pane profile</DropdownMenuLabel>
      <DropdownMenuItem>Agent</DropdownMenuItem>
      <DropdownMenuItem>Terminal</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

export const Menu: Story = {
  render: ({ onRename }) => <ActionsMenu onRename={onRename} />,
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions" }));
    await screen.findByRole("menu");
    await expect(screen.getByRole("menuitem", { name: "Archive" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.click(screen.getByRole("menuitem", { name: /Rename/ }));
    await expect(args.onRename).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  },
};

// The same menu left open, so its 32px items show in captures and their height is checked. Items
// are rows: radius 8, never a pill.
// Not modal: a modal menu hides the page from screen readers, which axe flags once the menu stays open.
export const MenuOpen: Story = {
  render: ({ onRename }) => <ActionsMenu onRename={onRename} modal={false} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Actions" }));
    const menu = await screen.findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
    for (const item of screen.getAllByRole("menuitem")) {
      await expect((item as HTMLElement).offsetHeight).toBe(32);
      await expect(getComputedStyle(item).borderTopLeftRadius).toBe("8px");
    }
    await expect(getComputedStyle(menu).paddingTop).toBe("4px");
    // Groups: a 1px line inset by the menu's padding, 4px above and below.
    const dividers = within(menu).getAllByRole("separator");
    await expect(dividers).toHaveLength(2);
    const items = screen.getAllByRole("menuitem");
    for (const divider of dividers) {
      const style = getComputedStyle(divider);
      await expect([style.height, style.marginTop, style.marginBottom]).toEqual([
        "1px",
        "4px",
        "4px",
      ]);
      await expect(divider.offsetLeft).toBe((items[0] as HTMLElement).offsetLeft);
      await expect(style.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    }
    const rename = getComputedStyle(screen.getByRole("menuitem", { name: /Rename/ }));
    await expect([rename.paddingTop, rename.paddingLeft, rename.lineHeight]).toEqual([
      "6px",
      "8px",
      "20px",
    ]);
  },
};

export const Hint: Story = {
  render: () => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost">Hover me</Button>
      </TooltipTrigger>
      <TooltipContent>Opens the command palette</TooltipContent>
    </Tooltip>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.hover(canvas.getByRole("button", { name: "Hover me" }));
    await expect(await screen.findByRole("tooltip")).toHaveTextContent("Opens the command palette");
  },
};
