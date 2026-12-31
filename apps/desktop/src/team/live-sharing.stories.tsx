import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, spyOn, waitFor, within } from "storybook/test";
import type { ChatShare, ChatTurn } from "@concors/api-client";
import { api } from "@/auth/api";
import { FleetContext } from "@/machines/fleet-context";
import { ChannelDiscovery } from "./channel-discovery";
import { ShareDestination } from "./share-destination";
import { ChatVisibility, AttachChat, AttachedChat, ShareCard } from "./share-controls";
import { channelChoices } from "./share-choices";
import type { ShareChoice, Sharing } from "./share-types";
import { SharedChatPanel } from "./shared-chat-panel";
import { SharingContext } from "./sharing";
import { TeamContext } from "./state";
import { ids, storyTeam, view } from "./story-fixtures";

const turns: ChatTurn[] = [
  { role: "user", text: "Check the launch plan." },
  {
    role: "assistant",
    text: "**Launch checks**\n\n- Build passed\n- Awaiting the release tag\n\n[Local file](file:///private/dev) ![Screenshot](https://example.invalid/view)",
  },
  { role: "user", text: "Run the tests again." },
];
const meta: Meta = {
  title: "Team/Live sharing",
  parameters: { layout: "fullscreen" },
  beforeEach() {
    const watch = spyOn(api, "watchChat").mockResolvedValue({
      snapshot: {
        status: "working",
        revision: 1,
        turns,
        activity: [
          { after: 1, kind: "read", fileCount: 2, status: "completed" },
          { after: 1, kind: "shell", program: "git", status: "failed", exitCode: 1 },
          { after: 3, kind: "shell", program: "pnpm", status: "running" },
        ],
      },
    });
    return () => watch.mockRestore();
  },
};
export default meta;

const choice: ShareChoice = {
  machineId: "local",
  projectId: "web",
  sessionId: "launch",
  title: "Check release plan",
  projectName: "Website",
  status: "done",
  repository: "example/site",
  provider: "claude",
};
const share: ChatShare = {
  ...choice,
  id: "reference",
  teamId: "studio",
  roomId: ids.design,
  messageId: "note",
  hostId: ids.sam,
  threadId: null,
  actionId: null,
  createdAt: "2026-12-20T15:45:00Z",
  saved: false,
  revoked: false,
  repository: "example/site",
  provider: "claude",
};
const select = fn();
const publish = fn(() => Promise.resolve());
const save = fn(() => Promise.resolve());
const stop = fn(() => Promise.resolve());
const fork = fn(() => Promise.resolve());
const sharing: Sharing = {
  teamId: "studio",
  user: ids.you,
  channels: [{ id: ids.design, name: "design" }],
  chats: [
    choice,
    { ...choice, sessionId: "build", title: "Build website", status: "working" },
    { ...choice, sessionId: "bot", title: "Bot request", actionId: "request" },
  ],
  destinations: [
    {
      id: "local",
      name: "This computer",
      projects: [
        { id: "api", name: "Server", repository: "example/api" },
        { id: "website", name: "Website", repository: "example/site" },
      ],
      agents: ["codex", "claude"],
    },
  ],
  shares: [share],
  artifacts: [
    {
      id: "out",
      shareId: share.id,
      roomId: ids.design,
      threadId: null,
      creatorId: ids.sam,
      actionId: null,
      audience: "channel",
      title: "Release notes",
      body: "The release is ready.",
      url: null,
      createdAt: share.createdAt,
    },
  ],
  discovery: true,
  selectedId: null,
  select,
  share: publish,
  save,
  stop,
  fork,
};

function Header({ shared = false }) {
  return (
    <FleetContext
      value={{ sources: [], unavailable: [], focused: "local", visit: fn(), report: fn() }}
    >
      <SharingContext value={{ ...sharing, shares: shared ? [{ ...share, hostId: ids.you }] : [] }}>
        <div className="flex w-full justify-end p-ds-2">
          <ChatVisibility sessionId="launch" />
        </div>
      </SharingContext>
    </FleetContext>
  );
}

export const ShareFromChat: StoryObj = {
  render: () => <Header />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Only you" }));
    const picker = within(await screen.findByRole("dialog", { name: "Chat visibility" }));
    await waitFor(() =>
      expect(picker.getByText(/entire history and future messages/)).toBeVisible(),
    );
    await userEvent.type(picker.getByRole("textbox", { name: "Message" }), "Check the plan");
    await userEvent.click(picker.getByRole("button", { name: "Share" }));
    await expect(publish).toHaveBeenCalledWith(choice, ids.design, "Check the plan");
  },
};

export const StopSharing: StoryObj = {
  render: () => <Header shared />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Shared in #design" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop sharing" }));
    await expect(stop).toHaveBeenCalledWith(expect.objectContaining({ id: share.id }));
  },
};

function Attachment() {
  const [selected, choose] = useState<ShareChoice>();
  const chats = channelChoices({ ...sharing, shares: [{ ...share, hostId: ids.you }] }, ids.design);
  return (
    <div className="grid justify-items-start gap-ds-2">
      {selected && (
        <AttachedChat chat={selected} disabled={false} remove={() => choose(undefined)} />
      )}
      <AttachChat
        attachment={{
          chats: [
            ...chats,
            { ...choice, sessionId: "api", title: "Plan migration", projectName: "Server" },
          ],
          selected,
          choose,
        }}
        disabled={false}
        focus={fn()}
      />
    </div>
  );
}

export const ShareFromChannel: StoryObj = {
  render: () => <Attachment />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Share a chat" }));
    const picker = within(await screen.findByRole("dialog", { name: "Share a chat" }));
    await expect(picker.queryByText("Bot request")).toBeNull();
    await expect(picker.queryByText("Check release plan")).toBeNull();
    const search = picker.getByRole("searchbox", { name: "Search chats and projects" });
    await userEvent.type(search, "server");
    await expect(picker.getByText("Plan migration")).toBeVisible();
    await expect(picker.queryByText("Build website")).toBeNull();
    await userEvent.clear(search);
    await userEvent.click(picker.getByRole("button", { name: /Build website/ }));
    await expect(canvas.getByText("Whole chat, live")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Remove chat" }));
    await expect(canvas.queryByText("Whole chat, live")).toBeNull();
  },
};

export const WatchAndFork: StoryObj = {
  render: () => (
    <TeamContext value={storyTeam()}>
      <div className="relative flex h-dvh w-full justify-end">
        <SharedChatPanel sharing={sharing} share={share} host="Sam Okafor" />
      </div>
    </TeamContext>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("Launch checks")).toBeVisible();
    await expect(canvas.queryByRole("textbox")).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Stop sharing" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Save for later" }));
    await expect(save).toHaveBeenCalledWith(share, true);
    const log = within(canvas.getByRole("log", { name: "Shared messages" }));
    await expect(log.getByText("2 tool calls")).toBeVisible();
    await expect(log.getByText(/failed · exit 1/)).toBeVisible();
    await expect(log.getByText("pnpm")).toBeVisible();
    await expect(canvas.getByText("Working")).toBeVisible();
    await expect(log.getByRole("button", { name: "Copy message" })).toBeVisible();
    await expect(log.queryByRole("link")).toBeNull();
    await expect(log.queryByRole("img")).toBeNull();
    await expect(canvas.getByRole("button", { name: "Fork" })).toBeVisible();
    await userEvent.click(log.getByRole("button", { name: "Fork from here" }));
    const picker = within(await screen.findByRole("dialog", { name: "Fork chat" }));
    await expect(picker.getByRole("combobox", { name: "Agent" })).toHaveTextContent("Claude");
    await expect(picker.getByRole("combobox", { name: "Project" })).toHaveTextContent("Website");
    await userEvent.click(picker.getByRole("button", { name: "Fork" }));
    await expect(fork).toHaveBeenCalledWith(
      share,
      { machineId: "local", projectId: "website", agent: "claude" },
      turns.slice(0, 2),
    );
  },
};

export const SwitchMachine: StoryObj = {
  render: () => (
    <ShareDestination
      sharing={{
        ...sharing,
        destinations: [
          ...sharing.destinations,
          {
            id: "remote",
            name: "Build machine",
            projects: [{ id: "other", name: "Docs", repository: "example/site" }],
            agents: ["claude"],
          },
        ],
      }}
      source={{ kind: "fork", share, turns }}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Fork" }));
    const picker = within(await screen.findByRole("dialog", { name: "Fork chat" }));
    const confirmFork = picker.getByRole("button", { name: "Fork" });
    await userEvent.click(picker.getByRole("combobox", { name: "Agent" }));
    await userEvent.click(await screen.findByRole("option", { name: "Codex" }));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await expect(confirmFork).toBeEnabled();
    await userEvent.click(picker.getByRole("combobox", { name: "Machine" }));
    await userEvent.click(await screen.findByRole("option", { name: "Build machine" }));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await expect(picker.getByRole("combobox", { name: "Project" })).toHaveTextContent("Docs");
    await expect(confirmFork).toBeDisabled();
    await userEvent.click(picker.getByRole("combobox", { name: "Agent" }));
    await userEvent.click(await screen.findByRole("option", { name: /Claude/ }));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    await userEvent.click(confirmFork);
    await expect(fork).toHaveBeenCalledWith(
      share,
      { machineId: "remote", projectId: "other", agent: "claude" },
      turns,
    );
  },
};

function Discovery() {
  const [tab, change] = useState("Messages");
  return (
    <ChannelDiscovery
      className="flex h-[70dvh] flex-col"
      sharing={sharing}
      roomId={ids.design}
      messages={[]}
      view={view}
      jump={fn()}
      earlier={null}
      tab={tab}
      change={change}
      header={null}
    >
      <ShareCard host={null} share={{ ...share, revoked: true }} onOpen={fn()} />
    </ChannelDiscovery>
  );
}

export const DiscoveryTabs: StoryObj = {
  render: () => <Discovery />,
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText(/no longer shared/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /Check release plan/ })).toBeNull();
    await userEvent.click(canvas.getByRole("tab", { name: "Shared chats" }));
    await userEvent.click(canvas.getByRole("button", { name: /Check release plan/ }));
    await expect(select).toHaveBeenCalledWith(share.id);
    await userEvent.click(canvas.getByRole("tab", { name: "Artifacts" }));
    await userEvent.click(canvas.getByText(/Release notes/));
    await expect(canvas.getByText("The release is ready.")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Open source chat" }));
    await expect(select).toHaveBeenCalledWith(share.id);
    await userEvent.click(canvas.getByRole("tab", { name: "Pins" }));
    await waitFor(() => expect(canvas.getByText("No pinned messages")).toBeVisible());
  },
};

export const Revoked: StoryObj = {
  render: () => (
    <TeamContext value={storyTeam()}>
      <div className="relative flex h-dvh w-full justify-end">
        <SharedChatPanel sharing={sharing} share={{ ...share, revoked: true }} host="Sam Okafor" />
      </div>
    </TeamContext>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByText("This chat is no longer shared.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Fork" })).toBeNull();
    await expect(canvas.queryByText(share.title)).toBeNull();
    await expect(api.watchChat).not.toHaveBeenCalled();
  },
};
