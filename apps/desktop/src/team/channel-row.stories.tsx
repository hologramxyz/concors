import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import type { AgentInfo } from "@concors/protocol";
import { FleetContext, type Source } from "@/machines/fleet-context";

import { TeamConversations } from "./sidebar";
import { TeamContext } from "./state";
import { ids, storyTeam } from "./story-fixtures";

const meta: Meta = { title: "Team/Channel row" };
export default meta;
type Story = StoryObj;

/**
 * The sidebar's agents, channels and direct messages, as SidebarItem rows: 36px at radius 8 (rows
 * are never pills). The open channel is the selected row (ink in light, a lighter grey with white
 * text in dark); an unread
 * one is medium weight with an ink dot; a starred one has a filled star; one with a draft, a pencil.
 */
export const Rows: Story = {
  // A bot's row is named by the bot and describes how it runs (aria-description, "Managed"), the
  // way the app draws it; axe's label-content-name-mismatch asks for the visible runtime in the
  // name too, so that one rule is off here.
  parameters: {
    a11y: { config: { rules: [{ id: "label-content-name-mismatch", enabled: false }] } },
  },
  render: () => (
    <TeamContext.Provider
      value={storyTeam({ current: ids.design, starred: [ids.releases, ids.leads] })}
    >
      <nav aria-label="Team" className="flex w-(--sidebar-width) flex-col gap-ds-4 bg-canvas p-2">
        <TeamConversations active />
      </nav>
    </TeamContext.Provider>
  ),
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement);
    const open = nav.getByRole("button", { name: "design" });
    await expect(open).toHaveAttribute("aria-current", "page");
    await expect(open.getBoundingClientRect().height).toBe(36);
    await expect(getComputedStyle(open).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    const unread = nav.getByRole("button", { name: "general" });
    await expect(unread).toHaveAttribute("data-unread", "true");
    await expect(getComputedStyle(unread).fontWeight).toBe("500");
    const plain = nav.getByRole("button", { name: "leads" });
    await expect(getComputedStyle(plain).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  },
};

const startedChatSource = (teamId: string): Source => ({
  host: {
    machineId: "background",
    label: "Background",
    connections: [],
    preferredConnectionId: null,
  },
  indexed: true,
  connection: {
    state: { status: "disconnected" },
    workspace: null,
    transport: null,
    execute: async () => {
      throw new Error("No interactive relay");
    },
    link: "connected",
    failed: false,
  },
  agents: [
    {
      id: "qa-session",
      name: "QA session",
      provider: "codex",
      status: "idle",
      botStart: { actionId: ids.actionDone, botId: ids.bot, teamId, userId: ids.you },
    } as AgentInfo,
  ],
  channels: [],
  canEdit: false,
});

const visit = fn();

export const IndexedBotStartedChat: Story = {
  render: () => {
    const team = storyTeam();
    if (!team.activeTeam) throw new Error("Team missing");
    const source = startedChatSource(team.activeTeam.id);
    return (
      <TeamContext.Provider value={team}>
        <FleetContext.Provider
          value={{ sources: [source], focused: "current", unavailable: [], visit, report: fn() }}
        >
          <TeamConversations active />
        </FleetContext.Provider>
      </TeamContext.Provider>
    );
  },
  play: async ({ canvasElement }) => {
    const group = canvasElement.querySelector<HTMLElement>(`[data-bot-sidebar-group="${ids.bot}"]`);
    if (!group) throw new Error("Bot row missing");
    await userEvent.click(within(group).getByRole("button", { name: /QA session/ }));
    await expect(visit).toHaveBeenCalledWith(expect.objectContaining({ machineId: "background" }), {
      kind: "agent",
      id: "qa-session",
    });
  },
};

export const ChannelOnlyBotStartedChat: Story = {
  render: () => {
    const team = storyTeam();
    const view = team.data.data;
    if (!team.activeTeam || !view) throw new Error("Team missing");
    const source = startedChatSource(team.activeTeam.id);
    const channelOnly = {
      ...team,
      data: {
        ...team.data,
        data: { ...view, bots: view.bots.map((bot) => ({ ...bot, canDm: false })) },
      },
    };
    return (
      <TeamContext.Provider value={channelOnly}>
        <FleetContext.Provider
          value={{ sources: [source], focused: "current", unavailable: [], visit, report: fn() }}
        >
          <TeamConversations active />
        </FleetContext.Provider>
      </TeamContext.Provider>
    );
  },
  play: async ({ canvasElement }) => {
    const group = canvasElement.querySelector<HTMLElement>(`[data-bot-sidebar-group="${ids.bot}"]`);
    if (!group) throw new Error("Bot row missing");
    await expect(within(group).getByRole("button", { name: "scout" })).toBeDisabled();
    await expect(within(group).getByRole("button", { name: /QA session/ })).toBeEnabled();
  },
};
