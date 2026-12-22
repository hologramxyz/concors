import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, within } from "storybook/test";

import { Badge } from "./badge";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";

const meta = {
  title: "UI/Badge",
  component: Badge,
  args: { children: "Badge" },
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "secondary", "destructive", "outline", "ghost", "link"],
    },
    size: { control: "select", options: ["default", "sm"] },
  },
} satisfies Meta<typeof Badge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Variants: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-2">
      {(["default", "secondary", "destructive", "outline", "ghost", "link"] as const).map(
        (variant) => (
          <Badge key={variant} {...args} variant={variant}>
            {variant}
          </Badge>
        ),
      )}
    </div>
  ),
};

/**
 * Two sizes. The small one is for a tag inside a menu or picker row, whose content is 20 tall, so
 * the row keeps its 32; the default is for everything else.
 */
export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-ds-2">
      <Badge variant="secondary">Owner</Badge>
      <Badge variant="secondary" size="sm">
        Owner
      </Badge>
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">Members</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuItem>
            <span className="min-w-0 flex-1 truncate">Sam Okafor</span>
            <Badge variant="secondary" size="sm">
              Member
            </Badge>
          </DropdownMenuItem>
          <DropdownMenuItem>Ana Lima</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const [regular, small] = within(canvasElement).getAllByText("Owner");
    await expect(regular?.offsetHeight).toBe(22);
    await expect(small?.offsetHeight).toBe(20);
    // A row with a small badge is as tall as one without (offsetHeight: the menu's opening zoom
    // scales its boxes).
    const [tagged, plain] = await screen.findAllByRole("menuitem");
    await expect(tagged?.offsetHeight).toBe(plain?.offsetHeight);
    await expect(tagged?.offsetHeight).toBe(32);
  },
};
