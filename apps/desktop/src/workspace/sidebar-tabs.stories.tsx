import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import type { AgentInfo } from "@concors/protocol";
import { ids, storyTeam } from "@/team/story-fixtures";
import { projectChatBots } from "./project-chat-bots";
import { sidebarRows, showInSidebar } from "./sidebar-rows";
import { SidebarTabRow } from "./sidebar-tabs";

const meta: Meta = { title: "Workspace/Project chats" };
export default meta;

const updatedAt = "2026-12-20T15:00:00Z";
const team = storyTeam();
if (!team.activeTeam) throw new Error("Team missing");
const launch: AgentInfo = {
  id: "build",
  name: "Build release branch",
  provider: "codex",
  projectId: "site",
  directory: "/site",
  model: null,
  threadId: null,
  turnId: "build-turn",
  status: "working",
  error: null,
  revision: 0,
  pending: [],
  attention: null,
  startedAt: updatedAt,
  updatedAt,
  turnStartedAt: updatedAt,
};
const botStart = {
  actionId: ids.actionDone,
  botId: ids.bot,
  teamId: team.activeTeam.id,
  userId: ids.you,
};
const chats: AgentInfo[] = [
  { ...launch, botStart },
  { ...launch, id: "fix", name: "Fix navigation", status: "done" },
  {
    ...launch,
    id: "review",
    name: "Review release PR",
    status: "needs_input",
    botStart: { ...botStart, actionId: ids.actionAway },
  },
];
const workspace = {
  projects: [
    {
      id: "site",
      name: "Website",
      directory: "/site",
      version: 1,
      tabs: chats.slice(0, 2).map(({ id }, i) => ({
        id,
        name: "Tab " + (i + 1),
        root: id,
        nodes: [{ kind: "pane" as const, id, profile: "chat" as const, sessionId: id }],
      })),
    },
  ],
};
const rows = sidebarRows(workspace, chats, []).rows.get("site")?.filter(showInSidebar) ?? [];
const bots = projectChatBots(chats, team);
const open = fn();

export const StartedByBot: StoryObj = {
  render: () => (
    <ul aria-label="Website" className="w-(--sidebar-width) bg-canvas p-ds-2">
      {rows.map((row) => (
        <SidebarTabRow
          key={row.key}
          row={row}
          chatBots={bots}
          now={Date.parse(updatedAt) + 60000}
          selected={row.key === "tab:build"}
          scheduled={false}
          onOpen={() => open(row.key)}
          onSession={open}
          onRename={undefined}
          onFork={undefined}
        />
      ))}
    </ul>
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(3);
    const [build, review] = canvas.getAllByRole("img", { name: "Started by scout" });
    for (const mark of [build, review]) {
      if (!mark) throw new Error("Missing bot origin");
      const row = mark.closest("button");
      const provider = row?.querySelector('[data-provider="codex"]');
      await expect(provider).toBeInTheDocument();
      await expect(provider?.contains(mark)).toBe(false);
    }
    await expect(build?.closest("button")?.querySelector("[data-row-state]")).toHaveAttribute(
      "data-row-state",
      "working",
    );
    await expect(review?.closest("button")?.querySelector("[data-row-state]")).toHaveAttribute(
      "data-row-state",
      "attention",
    );
    await userEvent.click(canvas.getByText("Review release PR"));
    await expect(open).toHaveBeenCalledWith("closed:review");
  },
};
