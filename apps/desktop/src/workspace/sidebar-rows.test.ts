import { expect, it } from "vitest";
import type { AgentInfo, TerminalInfo, WorkspaceSnapshot } from "@concors/protocol";
import { ids, storyTeam } from "@/team/story-fixtures";
import { projectChatBots } from "./project-chat-bots";
import { shortAge } from "@/lib/format-date";
import {
  chatState,
  rowState,
  rowStatusLabel,
  sidebarRows,
  stableOrder,
  showInSidebar,
  workspaceRowFolds,
} from "./sidebar-rows";

const workspace: Pick<WorkspaceSnapshot, "projects"> = {
  projects: [
    {
      id: "p",
      name: "studio",
      directory: "/repos/studio",
      version: 1,
      tabs: [
        {
          id: "chat-tab",
          name: "Tab 1",
          root: "chat-pane",
          nodes: [{ kind: "pane", id: "chat-pane", profile: "chat", sessionId: "open" }],
        },
        {
          id: "split-tab",
          name: "Tab 2",
          root: "split",
          nodes: [
            {
              kind: "split",
              id: "split",
              axis: "horizontal",
              ratio: 0.5,
              first: "claude-pane",
              second: "shell-pane",
            },
            { kind: "pane", id: "claude-pane", profile: "claude", sessionId: "cli" },
            { kind: "pane", id: "shell-pane", profile: "shell", sessionId: "shell" },
          ],
        },
        {
          id: "shell-tab",
          name: "Tab 3",
          root: "lone-shell",
          nodes: [{ kind: "pane", id: "lone-shell", profile: "shell", sessionId: null }],
        },
      ],
    },
    { id: "empty", name: "Workspace 1", directory: "/Users/me", version: 1, tabs: [] },
  ],
};
const agent = (id: string, patch: Partial<AgentInfo> = {}): AgentInfo => ({
  id,
  projectId: "p",
  provider: "codex",
  providerLabel: "Codex",
  name: `Chat ${id}`,
  directory: "/repos/studio",
  model: "gpt-5.5",
  threadId: `thread-${id}`,
  turnId: `turn-${id}`,
  status: "done",
  error: null,
  startedAt: "2026-09-20T00:00:00Z",
  updatedAt: "2026-09-20T00:00:00Z",
  turnStartedAt: null,
  revision: 1,
  pending: [],
  attention: null,
  ...patch,
});
const terminal = (id: string, patch: Partial<TerminalInfo> = {}): TerminalInfo => ({
  id,
  projectId: "p",
  profile: "shell",
  directory: "/repos/studio",
  status: "running",
  exitCode: null,
  error: null,
  startedAt: "2026-09-21T00:00:00Z",
  cols: 80,
  rows: 24,
  ...patch,
});

it("lists each workspace's open tabs in tab-bar order, then its closed chats newest first", () => {
  const { rows } = sidebarRows(
    workspace,
    [
      agent("open", { name: "hello?" }),
      agent("old", { updatedAt: "2026-09-18T00:00:00Z" }),
      agent("newer", { updatedAt: "2026-09-19T00:00:00Z" }),
    ],
    [
      terminal("cli", { profile: "claude", agentActivity: "idle" }),
      terminal("shell", { startedAt: "2026-09-22T00:00:00Z" }),
    ],
  );
  expect(
    rows.get("p")?.map((row) => [row.key, row.kind === "closed" ? row.chat.title : row.title]),
  ).toEqual([
    ["tab:chat-tab", "hello?"],
    // A split tab is one row, named after its first pane and timed by its newest.
    ["tab:split-tab", "Claude Code"],
    // A plain terminal is listed too, before it has even started.
    ["tab:shell-tab", "Terminal"],
    ["closed:newer", "Chat newer"],
    ["closed:old", "Chat old"],
  ]);
  const [chat, split, shell] = rows.get("p") ?? [];
  expect(chat).toMatchObject({ chats: 1 });
  expect(split).toMatchObject({ chats: 0 });
  // Its agents leave the plain shell out; its panes do not, for a sidebar that is the only way to it.
  expect(split?.kind === "tab" && split.sessions?.map((session) => session.name)).toEqual([
    "Claude Code",
  ]);
  expect(
    split?.kind === "tab" &&
      split.panes?.map((pane) => [pane.id, pane.name, pane.terminal, !!pane.status]),
  ).toEqual([
    ["claude-pane", "Claude Code", true, true],
    ["shell-pane", "Terminal", true, false],
  ]);
  expect(chat).toMatchObject({ tool: "chat", time: "2026-09-20T00:00:00Z" });
  // Claude Code started on the 21st, the shell beside it on the 22nd.
  expect(split).toMatchObject({ tool: "claude", time: "2026-09-22T00:00:00Z" });
  // Not started yet, so timed from when the list first showed it.
  expect(Date.parse(shell!.time)).toBeGreaterThan(Date.parse("2026-01-01T00:00:00Z"));
  expect(rows.get("empty")).toEqual([]);
});

it("lets a live agent elsewhere in a split speak for the row once the main pane's has stopped", () => {
  const live = (id: string) => terminal(id, { profile: "codex", agentActivity: "idle" });
  const split = (stopped: TerminalInfo) =>
    sidebarRows(workspace, [], [stopped, live("shell")]).rows.get("p")?.[1];
  // Its name still comes from the main pane; its status and click go to the agent still running.
  expect(split(terminal("cli", { profile: "claude", status: "exited" }))).toMatchObject({
    title: "Claude Code",
    terminal: { id: "shell" },
    tool: "codex",
  });
  expect(split(live("cli"))).toMatchObject({ terminal: { id: "cli" } });
});

it("keeps chats whose workspace was removed apart, once per pane, newest first", () => {
  const { rows, unavailable } = sidebarRows(
    workspace,
    [
      agent("gone", { projectId: "removed", updatedAt: "2026-09-18T00:00:00Z" }),
      agent("switched", {
        projectId: "removed",
        providerGroupId: "group",
        updatedAt: "2026-09-19T00:00:00Z",
      }),
      agent("before-switch", { projectId: "removed", providerGroupId: "group" }),
      agent("never-sent", { projectId: "removed", turnId: null }),
    ],
    [],
  );
  expect(unavailable.map((chat) => chat.id)).toEqual(["before-switch", "gone"]);
  expect([...rows.values()].flat().some((row) => row.kind === "closed")).toBe(false);
});

it("keeps rows where they were while hovered, with new rows after them", () => {
  const rows = [{ key: "c" }, { key: "a" }, { key: "new" }, { key: "b" }];
  expect(stableOrder(rows, ["a", "b", "c"]).map((row) => row.key)).toEqual(["a", "b", "c", "new"]);
  expect(stableOrder(rows, undefined)).toEqual(rows);
});

it("shows compact ages", () => {
  const now = Date.parse("2026-10-28T12:00:00Z");
  expect(shortAge("2026-10-28T11:59:40Z", now)).toBe("now");
  expect(shortAge("2026-10-28T11:58:00Z", now)).toBe("2m");
  expect(shortAge("2026-10-28T09:00:00Z", now)).toBe("3h");
  expect(shortAge("2026-10-25T12:00:00Z", now)).toBe("3d");
  expect(shortAge("2026-08-20T12:00:00Z", now)).toBe("2mo");
  expect(shortAge("2024-10-28T12:00:00Z", now)).toBe("2y");
});

it("dots a row only while its agent works or needs you", () => {
  const state = (chat: AgentInfo, cli = terminal("cli", { profile: "claude" })) =>
    rowState(sidebarRows(workspace, [chat, agent("closed")], [cli]).rows.get("p")![0]!);
  expect(state(agent("open"))).toBeUndefined();
  expect(state(agent("open", { status: "working" }))).toBe("working");
  expect(state(agent("open", { backgroundAgents: 1 }))).toBe("working");
  expect(state(agent("open", { status: "needs_input" }))).toBe("attention");
  expect(
    state(
      agent("open", {
        attention: { id: "a", kind: "done", createdAt: "2026-09-20T00:00:00Z", seen: false },
      }),
    ),
  ).toBe("done");
  expect(state(agent("open", { status: "failed" }))).toBe("failed");
  const cli = (patch: Partial<TerminalInfo>) =>
    rowState(
      sidebarRows(workspace, [], [terminal("cli", { profile: "claude", ...patch })]).rows.get(
        "p",
      )![1]!,
    );
  expect(cli({ agentActivity: "working" })).toBe("working");
  expect(cli({ agentActivity: "needs_input" })).toBe("attention");
  expect(cli({ agentActivity: "idle" })).toBeUndefined();
  expect(cli({ agentActivity: "idle", agentTurnCompleted: true })).toBe("done");
  // Closed chats keep their dots; otherwise they show a spinner only while finishing a turn.
  const closed = (patch: Partial<AgentInfo>) =>
    rowState(sidebarRows(workspace, [agent("closed", patch)], []).rows.get("p")![3]!);
  const attention = (kind: "done" | "needs_input", seen: boolean) => ({
    id: "a",
    kind,
    createdAt: "2026-09-20T00:00:00Z",
    seen,
  });
  expect(closed({ status: "needs_input" })).toBe("attention");
  expect(closed({ status: "working" })).toBe("working");
  expect(closed({ attention: attention("done", false) })).toBe("done");
  expect(closed({ attention: attention("done", true) })).toBeUndefined();
  // A question keeps its dot once opened, open or closed, until it is answered.
  expect(closed({ status: "needs_input", attention: attention("needs_input", true) })).toBe(
    "attention",
  );
  expect(
    state(agent("open", { status: "needs_input", attention: attention("needs_input", true) })),
  ).toBe("attention");
});

it("marks a split tab's row with the most urgent dot among its panes", () => {
  const split: Pick<WorkspaceSnapshot, "projects"> = {
    projects: [
      {
        id: "p",
        name: "studio",
        directory: "/repos/studio",
        version: 1,
        tabs: [
          {
            id: "tab",
            name: "Tab 1",
            root: "root",
            nodes: [
              {
                kind: "split",
                id: "root",
                axis: "horizontal",
                ratio: 0.5,
                first: "a",
                second: "b",
              },
              { kind: "pane", id: "a", profile: "chat", sessionId: "main" },
              { kind: "pane", id: "b", profile: "chat", sessionId: "side" },
            ],
          },
        ],
      },
    ],
  };
  const row = sidebarRows(
    split,
    [
      agent("main"),
      agent("side", {
        attention: { id: "a", kind: "done", createdAt: "2026-09-20T00:00:00Z", seen: false },
      }),
    ],
    [],
  ).rows.get("p")![0]!;
  expect(rowState(row)).toBe("done");
  // Two chats: the row cannot say which one a single-chat action means.
  expect(row).toMatchObject({ kind: "tab", chat: { id: "main" }, chats: 2 });
});

it("lists open tabs, pins and active or unread chats without idle history", () => {
  const tabs = Array.from({ length: 7 }, (_, n) => ({
    id: `tab-${n}`,
    name: `Tab ${n}`,
    root: `pane-${n}`,
    nodes: [{ kind: "pane" as const, id: `pane-${n}`, profile: "shell" as const, sessionId: null }],
  }));
  const seven: Pick<WorkspaceSnapshot, "projects"> = {
    projects: [{ id: "p", name: "studio", directory: "/repos/studio", version: 1, tabs }],
  };
  const dated = (n: number, patch: Partial<AgentInfo> = {}) =>
    agent(`c${n}`, { updatedAt: `2026-09-2${9 - n}T00:00:00Z`, ...patch });
  const unread = {
    attention: { id: "a", kind: "done" as const, createdAt: "2026-09-20T00:00:00Z", seen: false },
  };
  const rows = sidebarRows(
    seven,
    [
      dated(0),
      dated(1),
      dated(2),
      dated(3),
      dated(4, unread),
      dated(5, { pinned: true }),
      dated(6, { status: "working" }),
    ],
    [],
  ).rows.get("p")!;
  expect(rows.filter(showInSidebar).map((row) => row.key)).toEqual([
    "closed:c5",
    ...tabs.map((tab) => `tab:${tab.id}`),
    "closed:c4",
    "closed:c6",
  ]);
});

it("labels a row's tooltip only while something is happening", () => {
  const label = (chat: AgentInfo) =>
    rowStatusLabel(sidebarRows(workspace, [chat, agent("closed")], []).rows.get("p")![0]!);
  expect(label(agent("open"))).toBeUndefined();
  expect(label(agent("open", { status: "working" }))).toBe("Working");
  expect(label(agent("open", { status: "needs_input" }))).toBe("Needs your reply");
  expect(label(agent("open", { status: "failed" }))).toBe("Failed");
  const closed = (patch: Partial<AgentInfo>) =>
    rowStatusLabel(sidebarRows(workspace, [agent("closed", patch)], []).rows.get("p")![3]!);
  expect(closed({})).toBe("Closed");
  expect(closed({ status: "working" })).toBe("Working");
  const background = sidebarRows(
    workspace,
    [],
    [terminal("dev", { foregroundCommand: "npm run dev" })],
  ).rows.get("p")!;
  expect(rowStatusLabel(background.find((row) => row.kind === "terminal")!)).toBe(
    "Closed and still running",
  );
});

it("keeps a closed terminal that still runs something among the closed rows, by when it started", () => {
  const { rows } = sidebarRows(
    workspace,
    [agent("old", { updatedAt: "2026-09-18T00:00:00Z" })],
    [
      terminal("dev", { foregroundCommand: "npm run dev", startedAt: "2026-09-19T00:00:00Z" }),
      terminal("agent", {
        profile: "codex",
        agentActivity: "working",
        startedAt: "2026-09-17T00:00:00Z",
      }),
      // A shell waiting at a prompt has nothing to come back to.
      terminal("idle", { foregroundCommand: null }),
    ],
  );
  const closed = rows.get("p")?.slice(3) ?? [];
  expect(
    closed.map((row) => [row.key, row.kind === "closed" ? row.chat.title : row.title]),
  ).toEqual([
    ["terminal:dev", "npm run dev"],
    ["closed:old", "Chat old"],
    ["terminal:agent", "Codex"],
  ]);
  expect(closed.map(rowState)).toEqual(["running", undefined, "running"]);
});

it("keeps a closed terminal's tab name and its agent's state", () => {
  const background = (patch: Partial<TerminalInfo>) =>
    sidebarRows(
      { projects: [{ ...workspace.projects[0]!, tabs: [] }] },
      [],
      [terminal("cli", { profile: "claude", ...patch })],
      new Map([["cli", "test"]]),
    ).rows.get("p")![0]!;
  const waiting = background({ agentActivity: "needs_input" });
  expect(waiting.kind === "terminal" && waiting.title).toBe("test");
  expect(rowState(waiting)).toBe("attention");
  expect(rowState(background({ agentActivity: "working" }))).toBe("running");
  // Idle, it still runs with its pane closed: the grey dot says so.
  expect(rowState(background({ agentActivity: "idle" }))).toBe("running");
  expect(rowStatusLabel(waiting)).toBe("Closed, needs your reply");
  expect(rowStatusLabel(background({ agentActivity: "working" }))).toBe("Closed, working");
  expect(rowStatusLabel(background({ agentActivity: "idle" }))).toBe("Closed and still running");
});

it("hides idle CLIs but keeps working and waiting agents and running commands visible", () => {
  const rows = sidebarRows(
    workspace,
    [],
    [
      terminal("idle", { profile: "claude", agentActivity: "idle" }),
      terminal("working", { profile: "codex", agentActivity: "working" }),
      terminal("asking", { profile: "claude", agentActivity: "needs_input" }),
      terminal("dev", { foregroundCommand: "npm run dev" }),
    ],
  ).rows.get("p")!;
  const closed = rows.filter((row) => row.kind === "terminal");
  expect(closed.filter(showInSidebar).map((row) => row.key)).toEqual([
    "terminal:working",
    "terminal:asking",
    "terminal:dev",
  ]);
});

it("dots an open shell while it runs a command", () => {
  const shellTab: Pick<WorkspaceSnapshot, "projects"> = {
    projects: [
      {
        ...workspace.projects[0]!,
        tabs: [
          {
            id: "shell-tab",
            name: "Tab 1",
            root: "pane",
            nodes: [{ kind: "pane", id: "pane", profile: "shell", sessionId: "shell" }],
          },
        ],
      },
    ],
  };
  const shell = (foregroundCommand: string | null) =>
    rowState(
      sidebarRows(shellTab, [], [terminal("shell", { foregroundCommand })]).rows.get("p")![0]!,
    );
  expect(shell("make watch")).toBe("running");
  expect(shell(null)).toBeUndefined();
});

it("lists pinned chats first, open or closed, and keeps the rest in their order", () => {
  const { rows } = sidebarRows(
    workspace,
    [
      agent("open"),
      agent("old", { pinned: true, updatedAt: "2026-09-01T00:00:00Z" }),
      agent("recent", { updatedAt: "2026-09-25T00:00:00Z" }),
    ],
    [],
  );
  expect(rows.get("p")?.map((row) => row.key)).toEqual([
    "closed:old",
    "tab:chat-tab",
    "tab:split-tab",
    "tab:shell-tab",
    "closed:recent",
  ]);
  const pinnedOpen = sidebarRows(workspace, [agent("open", { pinned: true })], []).rows.get("p");
  expect(pinnedOpen?.[0]?.key).toBe("tab:chat-tab");
});

it("times a split tab by the newest activity in any of its panes, not only its main one", () => {
  const split: Pick<WorkspaceSnapshot, "projects"> = {
    projects: [
      {
        id: "p",
        name: "studio",
        directory: "/repos/studio",
        version: 1,
        tabs: [
          {
            id: "router",
            name: "Router",
            root: "root",
            nodes: [
              {
                kind: "split",
                id: "root",
                axis: "horizontal",
                ratio: 0.5,
                first: "a",
                second: "s",
              },
              { kind: "split", id: "s", axis: "vertical", ratio: 0.5, first: "b", second: "c" },
              { kind: "pane", id: "a", profile: "chat", sessionId: "main" },
              { kind: "pane", id: "b", profile: "chat", sessionId: "side" },
              { kind: "pane", id: "c", profile: "shell", sessionId: "shell" },
            ],
          },
        ],
      },
    ],
  };
  const time = (chats: AgentInfo[], terminals: TerminalInfo[] = []) =>
    sidebarRows(split, chats, terminals).rows.get("p")![0]!.time;
  // The main chat last ran yesterday; a prompt just now in the second pane is what the row shows.
  expect(
    time([
      agent("main", { updatedAt: "2026-11-05T08:00:00Z" }),
      agent("side", { updatedAt: "2026-11-06T00:30:00Z" }),
    ]),
  ).toBe("2026-11-06T00:30:00Z");
  // A terminal counts from when it started, like a terminal's own row.
  expect(
    time(
      [agent("main", { updatedAt: "2026-11-05T08:00:00Z" })],
      [terminal("shell", { startedAt: "2026-11-05T09:00:00Z" })],
    ),
  ).toBe("2026-11-05T09:00:00Z");
  // Main pane newest: unchanged from before.
  expect(
    time([
      agent("main", { updatedAt: "2026-11-06T02:00:00Z" }),
      agent("side", { updatedAt: "2026-11-06T00:30:00Z" }),
    ]),
  ).toBe("2026-11-06T02:00:00Z");
});

it("spins a split tab's row while any of its panes works, not only the main one", () => {
  const split: Pick<WorkspaceSnapshot, "projects"> = {
    projects: [
      {
        id: "p",
        name: "studio",
        directory: "/repos/studio",
        version: 1,
        tabs: [
          {
            id: "tab",
            name: "Main",
            root: "split",
            nodes: [
              {
                kind: "split",
                id: "split",
                axis: "horizontal",
                ratio: 0.5,
                first: "main",
                second: "beside",
              },
              { kind: "pane", id: "main", profile: "chat", sessionId: "main" },
              { kind: "pane", id: "beside", profile: "chat", sessionId: "beside" },
            ],
          },
        ],
      },
    ],
  };
  const unseen = {
    attention: { id: "a", kind: "done" as const, createdAt: "2026-09-20T00:00:00Z", seen: false },
  };
  const state = (main: Partial<AgentInfo>, beside: Partial<AgentInfo>) =>
    rowState(
      sidebarRows(split, [agent("main", main), agent("beside", beside)], []).rows.get("p")![0]!,
    );
  expect(state({}, {})).toBeUndefined();
  expect(state({}, { status: "working" })).toBe("working");
  expect(state({}, { backgroundAgents: 2 })).toBe("working");
  // A finish nobody has seen yet waits behind the work; a question does not.
  expect(state(unseen, { status: "working" })).toBe("working");
  expect(state({ status: "needs_input" }, { status: "working" })).toBe("attention");
  expect(state(unseen, {})).toBe("done");
});

it("marks a chat listed on its own as the tab showing only that chat is marked", () => {
  const attention = (kind: "done" | "needs_input", seen: boolean) => ({
    id: "a",
    kind,
    createdAt: "2026-09-20T00:00:00Z",
    seen,
  });
  const cases: [Partial<AgentInfo>, ReturnType<typeof chatState>][] = [
    [{}, undefined],
    [{ status: "working" }, "working"],
    [{ backgroundAgents: 1 }, "working"],
    [{ status: "needs_input", attention: attention("needs_input", true) }, "attention"],
    [{ status: "failed" }, "failed"],
    [{ attention: attention("done", false) }, "done"],
    [{ attention: attention("done", true) }, undefined],
  ];
  for (const [patch, expected] of cases) {
    expect(chatState(agent("open", patch))).toBe(expected);
    // The same chat in its workspace's tab row reads the same.
    expect(rowState(sidebarRows(workspace, [agent("open", patch)], []).rows.get("p")![0]!)).toBe(
      expected,
    );
  }
});

it("keeps a single project row and resolves managed bot attribution only in the requester's space", () => {
  const team = storyTeam();
  const botStart = {
    actionId: ids.actionDone,
    userId: ids.you,
    teamId: team.activeTeam!.id,
    botId: ids.bot,
  };
  const chats = [agent("open", { botStart }), agent("unrelated")];
  const rows = sidebarRows(workspace, chats, []).rows.get("p")!.filter(showInSidebar);
  expect(rows.map((row) => row.key)).toEqual(["tab:chat-tab", "tab:split-tab", "tab:shell-tab"]);
  expect(projectChatBots(chats, team)).toEqual(
    new Map([["open", { name: "scout", appearance: null }]]),
  );
  expect(projectChatBots(chats, { ...team, user: ids.ana }).size).toBe(0);
  expect(projectChatBots(chats, { ...team, activeTeam: undefined }).size).toBe(0);
  const solo = {
    ...team,
    activeTeam: undefined,
    solo: { id: botStart.teamId, name: "Personal", owner: ids.you },
    soloData: team.data,
  };
  expect(projectChatBots(chats, solo).get("open")?.name).toBe("scout");
  expect(projectChatBots(chats, { ...solo, soloData: team.soloData }).size).toBe(0);
});

it("resolves personal bots from the same machine and workspace only", () => {
  const team = storyTeam();
  const profile = agent("profile", {
    personalBot: {
      id: "bot",
      name: "ada",
      appearance: { seed: "editor" },
      role: "",
      instructions: "Review code",
      workspaceId: team.activeTeam!.id,
    },
  });
  const chat = agent("open", { personalBotStartId: "bot" });
  expect(projectChatBots([profile, chat], team).get(chat.id)).toEqual({
    name: "ada",
    appearance: { seed: "editor" },
  });
  expect(projectChatBots([chat], team).size).toBe(0);
  expect(projectChatBots([profile, chat], { ...team, activeTeam: undefined }).size).toBe(0);
});

it("a workspace row opens another project wherever the row is how a project is picked", () => {
  // Desktop, and an unfolded phone, whose header has no project button.
  expect(workspaceRowFolds(undefined, false)).toBe(false);
  expect(workspaceRowFolds("open", false)).toBe(false);
  expect(workspaceRowFolds("open", true)).toBe(true);
  // A phone picks its project in the header, so its rows only fold.
  expect(workspaceRowFolds("toggle", false)).toBe(true);
  expect(workspaceRowFolds("toggle", true)).toBe(true);
});
