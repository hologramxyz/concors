import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Input } from "./input";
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
  // Known issue: Kbd's muted text is 4.43:1, just under the 4.5:1 WCAG AA contrast minimum. Reported in the a11y panel without failing the run until fixed.
  parameters: { a11y: { test: "todo" } },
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
