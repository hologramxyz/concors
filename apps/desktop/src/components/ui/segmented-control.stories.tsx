import type { Meta, StoryObj } from "@storybook/react-vite";
import { Columns3, List } from "lucide-react";
import { useState } from "react";
import { expect } from "storybook/test";

import { SegmentedControl } from "./segmented-control";

const meta: Meta = { title: "UI/Segmented control" };
export default meta;
type Story = StoryObj;

function ListBoard({ initial = "list" as "list" | "board" }) {
  const [value, setValue] = useState(initial);
  return (
    <SegmentedControl
      aria-label="View"
      value={value}
      onValueChange={setValue}
      options={[
        { value: "list", label: "List", icon: <List aria-hidden="true" /> },
        { value: "board", label: "Board", icon: <Columns3 aria-hidden="true" /> },
      ]}
    />
  );
}

export const Default: Story = { render: () => <ListBoard /> };

/** The second option: the yellow thumb has slid across. */
export const SecondSelected: Story = { render: () => <ListBoard initial="board" /> };

/** Click and arrow keys move the choice, and focus follows it. */
export const Keyboard: Story = {
  render: () => <ListBoard />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("radio", { name: "Board" }));
    await expect(canvas.getByRole("radio", { name: "Board" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await userEvent.keyboard("{ArrowLeft}");
    await expect(canvas.getByRole("radio", { name: "List" })).toHaveFocus();
    await expect(canvas.getByRole("radio", { name: "List" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  },
};
