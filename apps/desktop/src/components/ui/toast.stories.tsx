import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor } from "storybook/test";

import { Button } from "./button";
import { Toast } from "./toast";

const meta: Meta<{ onExited: () => void }> = {
  title: "UI/Toast",
  args: { onExited: fn() },
};
export default meta;
type Story = StoryObj<{ onExited: () => void }>;

export const Shown: Story = {
  render: () => (
    <Toast
      open
      title="Chat deleted"
      description="It is gone from every device."
      action={<Button variant="outline">Undo</Button>}
    />
  ),
};

/** Closing plays the exit while still mounted, then unmounts and calls onExited once. */
export const Exit: Story = {
  render: ({ onExited }) => {
    function Example() {
      const [open, setOpen] = useState(true);
      return (
        <div className="flex flex-col items-start gap-3">
          <Button variant="outline" onClick={() => setOpen(false)}>
            Dismiss
          </Button>
          <Toast open={open} onExited={onExited} title="Saved" />
        </div>
      );
    }
    return <Example />;
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("status")).toHaveAttribute("data-state", "open");
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(canvas.queryByRole("status")).toBeNull());
    // onExited runs in an effect, just after the toast leaves the page.
    await waitFor(() => expect(args.onExited).toHaveBeenCalledOnce());
  },
};
