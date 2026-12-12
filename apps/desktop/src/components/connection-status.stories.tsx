import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor } from "storybook/test";

import { ConnectionStatus } from "./connection-status";

const meta = {
  title: "App/ConnectionStatus",
  component: ConnectionStatus,
  args: {
    endpoint: { url: "ws://127.0.0.1:7420/ws", kind: "local" },
    onReconnect: fn(),
  },
} satisfies Meta<typeof ConnectionStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Connected: Story = {
  args: {
    state: {
      status: "ready",
      daemon: { protocolVersion: "v1", daemonVersion: "0.20.13", status: "ready" },
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    const pill = canvas.getByRole("button", { name: "Daemon connection: Connected local" });
    await userEvent.click(pill);
    // The menu fades in, so wait for it to finish rather than checking mid-animation.
    await waitFor(() => expect(screen.getByText("0.20.13")).toBeVisible());
    // Reconnecting a healthy connection is not offered.
    await expect(screen.getByRole("menuitem", { name: "Reconnect" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await expect(args.onReconnect).not.toHaveBeenCalled();

    // Escape closes the menu and hands focus back to the pill.
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await expect(pill).toHaveFocus();
  },
};

export const Connecting: Story = { args: { state: { status: "connecting" } } };

export const Handshaking: Story = { args: { state: { status: "handshaking" } } };

export const Disconnected: Story = {
  args: { state: { status: "disconnected", reason: "The machine went to sleep" } },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Disconnected/ }));
    await waitFor(() => expect(screen.getByText("The machine went to sleep")).toBeVisible());
    await userEvent.click(screen.getByRole("menuitem", { name: "Reconnect" }));
    await expect(args.onReconnect).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  },
};

export const Error: Story = {
  args: {
    endpoint: { url: "wss://machine-7f3a.concors.app/ws", kind: "remote" },
    state: {
      status: "error",
      error: { code: "PROTOCOL_VERSION_UNSUPPORTED", message: "Daemon speaks v2 only" },
    },
  },
};

export const ResolvingEndpoint: Story = {
  args: { endpoint: null, state: { status: "connecting" } },
};
