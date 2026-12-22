import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor, within } from "storybook/test";

import { Walkthrough } from "./walkthrough";

const meta: Meta<typeof Walkthrough> = {
  title: "UI/What’s new",
  component: Walkthrough,
  args: {
    version: "1.2.0",
    onClose: fn(),
    returnFocus: () => null,
    // One, two and three lines of text, so a height that follows the page would show.
    cards: [
      { title: "Faster search", body: "Results appear as you type." },
      {
        title: "Make a bot from its character",
        body: "New bot opens the character board, and a name is all it needs: its role comes from the name you give it, and you can change it later.",
      },
      {
        title: "Review requests in Tasks",
        body: "Step through waiting requests, inspect commands and confirm suggested answers without leaving the board. Answered requests move on by themselves, and the next one opens in the same place, so your hand never has to move.",
      },
    ],
  },
};
export default meta;
type Story = StoryObj<typeof Walkthrough>;

/**
 * Shown once after an update. The dialog keeps its height from page to page, the close button is
 * the only way to skip, Next keeps its place when Back appears, and no button has focus until the
 * keyboard moves it there.
 */
export const Pages: Story = {
  play: async ({ args, userEvent }) => {
    const dialog = await screen.findByRole("dialog");
    const button = (name: string) => within(dialog).getByRole("button", { name });
    await waitFor(() => expect(dialog).toHaveFocus());
    // Its own size, which the opening zoom does not change.
    const height = dialog.offsetHeight;
    await expect(within(dialog).queryByRole("button", { name: "Skip" })).toBeNull();
    await expect(within(dialog).queryByRole("button", { name: "Back" })).toBeNull();
    // Measured from the dialog's edge, since the opening zoom moves both.
    const inset = () =>
      dialog.getBoundingClientRect().right - button("Next").getBoundingClientRect().right;
    const next = inset();

    await userEvent.click(button("Next"));
    await expect(
      within(dialog).getByRole("heading", { name: "Make a bot from its character" }),
    ).toBeInTheDocument();
    await expect(dialog.offsetHeight).toBe(height);
    await expect(button("Back")).toBeInTheDocument();
    await expect(inset()).toBeCloseTo(next, 0);

    await userEvent.keyboard("{ArrowRight}");
    await expect(dialog.offsetHeight).toBe(height);
    await expect(button("Close What’s new")).toBeInTheDocument();
    await userEvent.click(button("Done"));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

/** Escape closes it from any page, like the close button. */
export const Escape: Story = {
  play: async ({ args, userEvent }) => {
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(dialog).toHaveFocus());
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
