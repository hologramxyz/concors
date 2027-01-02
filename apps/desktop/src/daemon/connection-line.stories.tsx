import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { LOCAL_HOST } from "@/workspace/machines";
import { ConnectionLine } from "./connection-line";

const reconnecting = { kind: "reconnecting", text: "Reconnecting to agent-box…" } as const;
const unreachable = {
  kind: "unreachable",
  text: "Can't reach agent-box. Concors keeps retrying.",
} as const;

const meta = {
  title: "App/ConnectionLine",
  component: ConnectionLine,
  parameters: { layout: "fullscreen" },
  args: {
    host: { ...LOCAL_HOST, label: "agent-box" },
    organizationId: undefined,
    notice: reconnecting,
    trying: false,
    onRetry: fn(),
  },
} satisfies Meta<typeof ConnectionLine>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reconnecting: Story = {
  args: { onRetry: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Reconnecting to agent-box…");
    await expect(canvas.getByRole("button", { name: "What's wrong?" })).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Retry now" }));
    // Refused at once, it still says it tried; asking again meanwhile adds no second attempt.
    const retrying = canvas.getByRole("button", { name: "Retrying…" });
    await expect(retrying).toHaveFocus();
    await userEvent.click(retrying);
    await expect(args.onRetry).toHaveBeenCalledOnce();
    await expect(
      await canvas.findByRole("button", { name: "Retry now" }, { timeout: 3_000 }),
    ).toHaveFocus();
  },
};

export const Unreachable: Story = {
  args: { notice: unreachable },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "Can't reach agent-box. Concors keeps retrying.",
    );
    await expect(canvas.getByRole("button", { name: "What's wrong?" })).toBeVisible();
  },
};

/** Nothing to look into: access has to be given back. */
export const AccessRevoked: Story = {
  args: { notice: { kind: "revoked", text: "Access revoked" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Access revoked");
    await expect(canvas.queryByRole("button", { name: "What's wrong?" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Retry now" })).toBeVisible();
  },
};

/** A phone with no network: nothing to ask the machine until it is back. */
export const DeviceOffline: Story = {
  args: {
    notice: {
      kind: "offline",
      text: "This device is offline. Concors reconnects by itself.",
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("This device is offline.");
    await expect(canvas.queryByRole("button")).toBeNull();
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
  args: { notice: unreachable },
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
  args: {
    notice: {
      kind: "reconnecting",
      text: `Reconnecting to ${"a-machine-with-a-very-long-name-".repeat(4)}…`,
    },
  },
  decorators: narrow,
  play: async ({ canvas }) => {
    const line = canvas.getByRole("status");
    await expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
    const text = canvas.getByText(/^Reconnecting to/);
    await expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
    await expect(canvas.getByRole("button", { name: "Retry now" })).toBeVisible();
  },
};
