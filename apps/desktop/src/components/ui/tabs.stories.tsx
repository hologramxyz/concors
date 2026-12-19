import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

const meta: Meta = { title: "UI/Tabs" };
export default meta;
type Story = StoryObj;

const Example = ({ initial = "general" }) => (
  <Tabs defaultValue={initial} className="w-80">
    <TabsList aria-label="Settings sections">
      <TabsTrigger value="general">General</TabsTrigger>
      <TabsTrigger value="appearance">Appearance</TabsTrigger>
      <TabsTrigger value="shortcuts" disabled>
        Shortcuts
      </TabsTrigger>
    </TabsList>
    <TabsContent value="general" className="text-[length:var(--text-ui)] text-fg-secondary">
      General settings.
    </TabsContent>
    <TabsContent value="appearance" className="text-[length:var(--text-ui)] text-fg-secondary">
      Appearance settings.
    </TabsContent>
  </Tabs>
);

export const Default: Story = { render: () => <Example /> };
export const SecondActive: Story = { render: () => <Example initial="appearance" /> };

/** Arrow keys move between tabs; the indicator follows the active one. */
export const Keyboard: Story = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "General" }));
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("tab", { name: "Appearance" })).toHaveAttribute(
      "data-state",
      "active",
    );
    await expect(canvas.getByText("Appearance settings.")).toBeVisible();
  },
};
