import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { Button } from "./button";
import { Notice } from "./notice";

const meta: Meta = {
  title: "UI/Notice",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="flex w-[520px] flex-col gap-ds-2 bg-surface p-ds-4">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

/** Every tone: neutral, info, warning, danger, and the yellow attention notice. */
export const Tones: Story = {
  render: () => (
    <>
      <Notice>Previews running on this machine stop when it sleeps.</Notice>
      <Notice tone="info">A new version of the daemon is ready.</Notice>
      <Notice tone="warning">Close to the chat limit: 18 of 20 chats are open.</Notice>
      <Notice tone="danger">Couldn’t reach the machine. Check that it is awake.</Notice>
      <Notice tone="attention" action={<Button size="sm">Review</Button>}>
        2 requests need your approval.
      </Notice>
    </>
  ),
  play: async ({ canvasElement }) => {
    const notices = [...canvasElement.querySelectorAll<HTMLElement>("[data-slot=notice]")];
    await expect(notices.map((n) => n.dataset["tone"])).toEqual([
      "neutral",
      "info",
      "warning",
      "danger",
      "attention",
    ]);
    // Yellow only for what needs the person.
    await expect(canvasElement.querySelectorAll(".bg-attention")).toHaveLength(1);
    await expect(getComputedStyle(notices[0] as HTMLElement).borderTopLeftRadius).toBe("12px");
  },
};
