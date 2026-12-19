import type { Meta, StoryObj } from "@storybook/react-vite";
import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { expect, fn } from "storybook/test";

import { Button } from "./button";

const meta = {
  title: "UI/Button",
  component: Button,
  args: { children: "Button", onClick: fn() },
  argTypes: {
    variant: {
      control: "select",
      options: ["default", "outline", "secondary", "ghost", "destructive", "link", "attention"],
    },
    size: {
      control: "select",
      options: ["sm", "md", "lg", "xl", "icon-sm", "icon", "icon-lg", "icon-xl"],
    },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Button" }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

export const Variants: Story = {
  render: (args) => (
    <div className="flex flex-wrap items-center gap-2">
      {(
        ["default", "outline", "secondary", "ghost", "destructive", "link", "attention"] as const
      ).map((variant) => (
        <Button key={variant} {...args} variant={variant}>
          {variant}
        </Button>
      ))}
    </div>
  ),
};

export const WithIcon: Story = {
  args: {
    children: (
      <>
        <Plus aria-hidden="true" />
        New chat
      </>
    ),
  },
};

export const IconOnly: Story = {
  args: {
    size: "icon",
    variant: "ghost",
    "aria-label": "Delete",
    children: <Trash2 aria-hidden="true" />,
  },
};

/** Disabled: the primary turns neutral grey with disabled text. */
export const Disabled: Story = {
  args: { disabled: true },
  render: (args) => (
    <div className="flex flex-wrap items-center gap-2">
      <Button {...args}>Button</Button>
      <Button {...args} variant="secondary">
        Secondary
      </Button>
    </div>
  ),
  play: async ({ args, canvas }) => {
    const button = canvas.getByRole("button", { name: "Button" });
    await expect(button).toBeDisabled();
    await expect(args.onClick).not.toHaveBeenCalled();
    const style = getComputedStyle(button);
    await expect(style.opacity).toBe("1");
    await expect(style.backgroundColor).not.toBe("rgb(254, 206, 0)");
  },
};

/** A long label stays on one line and truncates with an ellipsis at the button's width. */
export const Truncated: Story = {
  args: { children: "Update and restart to install the new version of the daemon" },
  decorators: [
    (Story) => (
      <div className="w-48">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button");
    const label = button.querySelector("span");
    if (!label) throw new Error("No label");
    await expect(button.getBoundingClientRect().height).toBe(28);
    await expect(button.getBoundingClientRect().width).toBeLessThanOrEqual(192);
    await expect(getComputedStyle(label).textOverflow).toBe("ellipsis");
    await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
  },
};

/** Keyboard focus draws the focus ring: ink in light, white in dark, 2px off a primary. */
export const Focused: Story = {
  args: { children: "Save" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "Save" })).toHaveFocus();
  },
};

/** Busy: the label says what is happening, the button is disabled and marked busy. */
export const Loading: Story = {
  args: {
    disabled: true,
    "aria-busy": true,
    children: (
      <>
        <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
        Installing…
      </>
    ),
  },
};

/** The size scale: sm 24, md 28, lg 32, xl 40, and icon-only squares of the same heights. */
export const Sizes: Story = {
  render: (args) => (
    <div className="flex flex-col gap-ds-4">
      <div className="flex flex-wrap items-center gap-2">
        {(["sm", "md", "lg", "xl"] as const).map((size) => (
          <Button key={size} {...args} size={size}>
            <Plus aria-hidden="true" />
            {size}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(["icon-sm", "icon", "icon-lg", "icon-xl"] as const).map((size) => (
          <Button key={size} {...args} size={size} variant="secondary" aria-label={`Add (${size})`}>
            <Plus aria-hidden="true" />
          </Button>
        ))}
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const expected: Record<string, [number, number, string]> = {
      sm: [24, 14, "12px"],
      md: [28, 16, "14px"],
      lg: [32, 16, "14px"],
      xl: [40, 20, "16px"],
      "icon-sm": [24, 14, ""],
      icon: [28, 16, ""],
      "icon-lg": [32, 16, ""],
      "icon-xl": [40, 20, ""],
    };
    for (const button of canvasElement.querySelectorAll<HTMLElement>("[data-slot=button]")) {
      const size = button.dataset["size"] ?? "";
      const [height, icon, text] = expected[size] ?? [0, 0, ""];
      const box = button.getBoundingClientRect();
      const svg = button.querySelector("svg")?.getBoundingClientRect();
      await expect(`${size} ${box.height} icon ${svg?.width}`).toBe(
        `${size} ${height} icon ${icon}`,
      );
      if (size.startsWith("icon"))
        await expect(`${size} width ${box.width}`).toBe(`${size} width ${height}`);
      else await expect(`${size} ${getComputedStyle(button).fontSize}`).toBe(`${size} ${text}`);
    }
  },
};

const SIZES = ["sm", "md", "lg", "xl", "icon-sm", "icon", "icon-lg", "icon-xl"] as const;
const VARIANTS = [
  "default",
  "outline",
  "secondary",
  "ghost",
  "destructive",
  "link",
  "attention",
] as const;

/** Every button is a pill: each size in each variant has the 999px radius. */
export const Shapes: Story = {
  render: (args) => (
    <div className="flex flex-col gap-2">
      {VARIANTS.map((variant) => (
        <div key={variant} className="flex flex-wrap items-center gap-2">
          {SIZES.map((size) =>
            size.startsWith("icon") ? (
              <Button
                key={size}
                {...args}
                variant={variant}
                size={size}
                aria-label={`Add (${variant}, ${size})`}
              >
                <Plus aria-hidden="true" />
              </Button>
            ) : (
              <Button key={size} {...args} variant={variant} size={size}>
                {variant} {size}
              </Button>
            ),
          )}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const buttons = [...canvasElement.querySelectorAll<HTMLElement>("[data-slot=button]")];
    await expect(buttons).toHaveLength(SIZES.length * VARIANTS.length);
    for (const button of buttons) {
      const style = getComputedStyle(button);
      await expect(
        `${button.dataset["variant"]} ${button.dataset["size"]} ${style.borderTopLeftRadius} ${style.borderBottomRightRadius}`,
      ).toBe(`${button.dataset["variant"]} ${button.dataset["size"]} 999px 999px`);
    }
  },
};
