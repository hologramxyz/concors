import type { Meta, StoryObj } from "@storybook/react-vite";
import { AGENT_SESSION_WARNING, type AgentInfo } from "@concors/protocol";
import { expect, fn, screen, waitFor } from "storybook/test";

import type { ChatActions } from "./chat-actions";
import { ChatLimitBanner } from "./chat-limit";

const KEPT = "concors.chatLimitKeptAt";
const changes = fn();
/** Every change a chat can be asked for, recorded. */
const actions = new Proxy({} as ChatActions, {
  get:
    (_target, name) =>
    (...args: unknown[]) => {
      changes(name, ...args);
      return Promise.resolve();
    },
});
const chats = Array.from(
  { length: AGENT_SESSION_WARNING },
  (_, index) =>
    ({
      id: `chat-${index}`,
      name: `Chat ${index + 1}`,
      projectId: "website",
      provider: "codex",
      status: "done",
      pinned: false,
      updatedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }) as unknown as AgentInfo,
);

const meta: Meta = {
  title: "Agents/Chat limit",
  render: () => (
    <div className="w-[216px] bg-canvas p-ds-2">
      <ChatLimitBanner workspace={null} chats={chats} actions={actions} />
    </div>
  ),
  beforeEach: () => {
    localStorage.removeItem(KEPT);
    changes.mockClear();
    return () => localStorage.removeItem(KEPT);
  },
};
export default meta;
type Story = StoryObj;

/** The card goes away until another chat is saved, and no chat was touched. */
const kept = async (canvasElement: HTMLElement) => {
  await waitFor(() => expect(canvasElement.querySelector('[data-slot="sidebar-card"]')).toBeNull());
  await expect(localStorage.getItem(KEPT)).toBe(String(AGENT_SESSION_WARNING));
  await expect(changes).not.toHaveBeenCalled();
};

/** The × only closes the card: every chat is kept, as with "Keep all". */
export const Dismissed: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Dismiss" }));
    await kept(canvasElement);
  },
};

/** "Keep all" in the review does the same. */
export const KeepAll: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Review" }));
    await userEvent.click(await screen.findByRole("button", { name: "Keep all" }));
    await kept(canvasElement);
    // The review has gone too, so its colours are not measured halfway through its fade.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
};
