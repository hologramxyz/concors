import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { LOCAL_HOST } from "@/workspace/machines";
import { ConnectionLine } from "./connection-line";

const meta = {
  title: "App/ConnectionLine",
  component: ConnectionLine,
  parameters: { layout: "fullscreen" },
  args: {
    host: { ...LOCAL_HOST, label: "agent-box" },
    organizationId: undefined,
    connection: { link: "reconnecting", error: null, reconnectNow: fn() },
    refused: false,
  },
} satisfies Meta<typeof ConnectionLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reconnecting: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Reconnecting to agent-box…");
    await expect(canvas.getByRole("button", { name: "What's wrong?" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Retry now" }));
    await expect(args.connection.reconnectNow).toHaveBeenCalledOnce();
  },
};

export const Unreachable: Story = {
  args: { connection: { link: "offline", error: "timeout", reconnectNow: fn() } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Can't reach agent-box. Concors keeps retrying.",
    );
    await expect(canvas.getByRole("button", { name: "What's wrong?" })).toBeVisible();
  },
};

/** Nothing to look into: access has to be given back. */
export const AccessRevoked: Story = {
  args: { connection: { link: "offline", error: "Access revoked", reconnectNow: fn() } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Access revoked");
    await expect(canvas.queryByRole("button", { name: "What's wrong?" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Retry now" })).toBeVisible();
  },
};

export const LongMachineName: Story = {
  args: { host: { ...LOCAL_HOST, label: "a-machine-with-a-very-long-name-".repeat(6) } },
  decorators: [
    (Story) => (
      <div className="w-[390px]">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const line = canvas.getByRole("status");
    await expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
    await expect(canvas.getByRole("button", { name: "Retry now" })).toBeVisible();
  },
};
