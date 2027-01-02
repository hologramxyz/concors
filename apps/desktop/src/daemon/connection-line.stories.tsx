import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { LOCAL_HOST } from "@/workspace/machines";
import { ConnectionLine } from "./connection-line";

const away = {
  state: { status: "disconnected" },
  link: "reconnecting",
  error: null,
  failed: true,
  reconnectNow: fn(),
} as const;

const meta = {
  title: "App/ConnectionLine",
  component: ConnectionLine,
  parameters: { layout: "fullscreen" },
  args: {
    host: { ...LOCAL_HOST, label: "agent-box" },
    organizationId: undefined,
    connection: away,
    refused: false,
  },
} satisfies Meta<typeof ConnectionLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reconnecting: Story = {
  args: { connection: { ...away, reconnectNow: fn() } },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Reconnecting to agent-box…");
    await expect(canvas.getByRole("button", { name: "What's wrong?" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Retry now" }));
    // Refused at once, it still says it tried; asking again meanwhile adds no second attempt.
    const retrying = canvas.getByRole("button", { name: "Retrying…" });
    await expect(retrying).toHaveFocus();
    await userEvent.click(retrying);
    await expect(args.connection.reconnectNow).toHaveBeenCalledOnce();
    await expect(
      await canvas.findByRole("button", { name: "Retry now" }, { timeout: 3_000 }),
    ).toHaveFocus();
  },
};

export const Unreachable: Story = {
  args: { connection: { ...away, link: "offline" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Can't reach agent-box. Concors keeps retrying.",
    );
    await expect(canvas.getByRole("button", { name: "What's wrong?" })).toBeVisible();
  },
};

/** Nothing to look into: access has to be given back. */
export const AccessRevoked: Story = {
  args: { connection: { ...away, link: "offline", error: "Access revoked" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Access revoked");
    await expect(canvas.queryByRole("button", { name: "What's wrong?" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Retry now" })).toBeVisible();
  },
};

const narrow: Story["decorators"] = [
  (Story) => (
    <div className="w-[280px]">
      <Story />
    </div>
  ),
];

/** Every word stays readable: the actions drop below the text rather than cutting it off. */
export const Narrow: Story = {
  args: { connection: { ...away, link: "offline" } },
  decorators: narrow,
  play: async ({ canvas }) => {
    const text = canvas.getByText("Can't reach agent-box. Concors keeps retrying.");
    await expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
    const retry = canvas.getByRole("button", { name: "Retry now" });
    await expect(retry.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      text.getBoundingClientRect().bottom,
    );
  },
};

export const LongMachineName: Story = {
  args: { host: { ...LOCAL_HOST, label: "a-machine-with-a-very-long-name-".repeat(4) } },
  decorators: narrow,
  play: async ({ canvas }) => {
    const line = canvas.getByRole("status");
    await expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
    const text = canvas.getByText(/^Reconnecting to/);
    await expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
    await expect(canvas.getByRole("button", { name: "Retry now" })).toBeVisible();
  },
};
