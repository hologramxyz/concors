import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { FleetContext, type Source } from "@/machines/fleet-context";

import { TeamConversations } from "./sidebar";
import { TeamContext } from "./state";
import { ids, storyTeam } from "./story-fixtures";

const meta: Meta = { title: "Team/Channel row" };
export default meta;
type Story = StoryObj;

export const Rows: Story = {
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
    await expect(nav.queryByRole("region", { name: "Bots" })).toBeNull();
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
      status: "working",
      projectId: "website",
      directory: "/website",
      model: null,
      threadId: null,
      turnId: "turn",
      error: null,
      revision: 1,
      pending: [],
      attention: null,
      startedAt: "2026-12-12T11:00:00Z",
      updatedAt: "2026-12-12T11:00:00Z",
      turnStartedAt: "2026-12-12T11:00:00Z",
      botStart: {
        roomId: ids.design,
        actionId: ids.actionDone,
        botId: ids.bot,
        teamId,
        userId: ids.you,
      },
    },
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
    const group = canvasElement.querySelector<HTMLElement>(
      `[data-channel-sidebar-group="${ids.design}"]`,
    );
    if (!group) throw new Error("Channel missing");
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
    const group = canvasElement.querySelector<HTMLElement>(
      `[data-channel-sidebar-group="${ids.design}"]`,
    );
    if (!group) throw new Error("Channel missing");
    await expect(within(group).queryByRole("button", { name: "scout" })).toBeNull();
    await expect(within(group).getByRole("img", { name: "Started by scout" })).toBeVisible();
    await expect(within(group).getByRole("button", { name: /QA session/ })).toBeEnabled();
  },
};

export const PersonalChannelShortcuts: Story = {
  render: () => {
    const team = storyTeam();
    if (!team.activeTeam) throw new Error("Team missing");
    const source = startedChatSource(team.activeTeam.id);
    const agent = source.agents[0];
    const start = agent?.botStart;
    if (!agent || !start) throw new Error("Chat missing");
    source.agents.push(
      { ...agent, id: "pinned", name: "Release notes", status: "done", pinned: true },
      { ...agent, id: "read", name: "Reviewed", status: "done" },
      { ...agent, id: "dm", name: "Private chat", botStart: { ...start, roomId: ids.dm } },
      { ...agent, id: "legacy", name: "Unknown room", botStart: { ...start, roomId: undefined } },
      { ...agent, id: "other", name: "Other person", botStart: { ...start, userId: ids.sam } },
      {
        ...agent,
        id: "different-team",
        name: "Other team",
        botStart: { ...start, teamId: "another-team" },
      },
      {
        ...agent,
        id: "needs-input",
        name: "Approve the deploy",
        status: "needs_input",
        botStart: { ...start, roomId: ids.leads },
      },
    );
    return (
      <TeamContext.Provider
        value={{
          ...team,
          activeTeam: undefined,
          solo: { ...team.activeTeam, owner: ids.you },
          soloData: team.data,
        }}
      >
        <FleetContext.Provider
          value={{ sources: [source], focused: "current", unavailable: [], visit, report: fn() }}
        >
          <nav
            aria-label="Personal"
            className="flex w-(--sidebar-width) flex-col gap-ds-4 bg-canvas p-ds-2"
          >
            <TeamConversations active />
          </nav>
        </FleetContext.Provider>
      </TeamContext.Provider>
    );
  },
  play: async ({ canvasElement }) => {
    const design = canvasElement.querySelector<HTMLElement>(
      `[data-channel-sidebar-group="${ids.design}"]`,
    );
    const leads = canvasElement.querySelector<HTMLElement>(
      `[data-channel-sidebar-group="${ids.leads}"]`,
    );
    if (!design || !leads) throw new Error("Channels missing");
    await expect(within(design).getByRole("button", { name: /QA session/ })).toBeVisible();
    await expect(within(design).getByRole("button", { name: /Release notes/ })).toBeVisible();
    await expect(within(leads).getByRole("button", { name: /Approve the deploy/ })).toBeVisible();
    await expect(canvasElement.querySelectorAll("[data-bot-started-chat-row]")).toHaveLength(3);
  },
};
