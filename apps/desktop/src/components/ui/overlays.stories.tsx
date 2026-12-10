import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor } from "storybook/test";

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
  DropdownMenuShortcut,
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
  // Known issue: the destructive button's text contrast is 3.26:1 (see UI/Button Variants). Reported in the a11y panel without failing the run until fixed.
  parameters: { a11y: { test: "todo" } },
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

export const Menu: Story = {
  render: ({ onRename }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">Actions</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Chat</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onRename}>
          Rename
          <DropdownMenuShortcut>⌘R</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled>Archive</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ),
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
