import { describe, expect, it } from "vitest";
import type { SharedMachine } from "@concors/api-client";
import type { AgentInfo, WorkspaceSnapshot, WorkspaceTab } from "@concors/protocol";

import {
  keptShares,
  machineOf,
  remoteChat,
  remotePaneOf,
  remotePanePlacement,
  sharedHost,
  sharedWorkspaces,
} from "./shared";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P1 = uuid(1),
  P2 = uuid(2);
const [S1, S2, S3, S4, S5] = [11, 12, 13, 14, 15].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
];

const entry = (overrides: Partial<SharedMachine["machine"]> = {}): SharedMachine => ({
  machine: {
    id: "dashk-machine",
    name: "dashk-box",
    icon: null,
    hostname: "dashk.example",
    connection: "direct",
    status: "running",
    organizationId: "team",
    ...overrides,
  },
  owner: { userId: "u-dashk", name: "Dashk" },
  grants: [
    { p: P1, r: "steer" },
    { p: P2, s: S4, r: "watch" },
  ],
  names: { workspaces: [], chats: [] },
});

const agent = (id: string, projectId: string, extra: Partial<AgentInfo> = {}) =>
  ({ id, projectId, name: `Chat ${id.slice(-2)}`, ...extra }) as AgentInfo;

const chatTab = (id: number, sessionId: string | null, remote?: object): WorkspaceTab => ({
  id: uuid(id),
  name: "Tab",
  root: uuid(id + 500),
  nodes: [
    {
      id: uuid(id + 500),
      kind: "pane",
      profile: "chat",
      sessionId,
      ...(remote ? { remote } : {}),
    } as WorkspaceTab["nodes"][number],
  ],
});

const snapshot = (tabs: WorkspaceTab[], selection: WorkspaceSnapshot["selection"]) =>
  ({
    schemaVersion: 1,
    machineId: uuid(90),
    epoch: uuid(91),
    revision: 1,
    projects: [{ id: P1, name: "Desk", directory: "/d", version: 4, tabs }],
    selection,
  }) as WorkspaceSnapshot;

describe("shared with you", () => {
  it("names a teammate's machine after them, and reaches it only with an address", () => {
    expect(machineOf("Dashk")).toBe("Dashk's machine");
    expect(sharedHost(entry())?.connections[0]).toMatchObject({ url: "wss://dashk.example/ws" });
    expect(sharedHost(entry({ hostname: null }))).toBeNull();
    expect(sharedHost(entry({ hostname: "not a host" }))).toBeNull();
  });

  it("lists open chats of a shared workspace and chats shared on their own, never bots", () => {
    const workspace = {
      projects: [
        {
          id: P1,
          name: "Ava Studio",
          directory: "/a",
          version: 1,
          tabs: [chatTab(1, S1), chatTab(2, S2), chatTab(3, S5)],
        },
        { id: P2, name: "Concors", directory: "/c", version: 1, tabs: [] },
      ],
    };
    const agents = [
      agent(S1, P1),
      agent(S2, P1, { botId: uuid(99) }),
      agent(S3, P1), // closed: not in a tab, not shared on its own
      agent(S4, P2), // shared on its own, closed
      agent(S5, P1, { supervisor: true }),
    ];
    const listed = sharedWorkspaces(workspace, agents, entry().grants);
    expect(listed.map((item) => [item.project.name, item.chats.map((chat) => chat.id)])).toEqual([
      ["Ava Studio", [S1]],
      ["Concors", [S4]],
    ]);
    expect(sharedWorkspaces(null, agents, entry().grants)).toEqual([]);
  });

  it("puts a shared chat beside the pane in view, or in a tab of its own, or nowhere", () => {
    const tab = chatTab(1, S1);
    const focused = tab.nodes[0]!.id;
    expect(
      remotePanePlacement(snapshot([tab], { projectId: P1, tabId: tab.id }), focused),
    ).toMatchObject({
      tab: { id: tab.id },
      paneId: focused,
    });
    expect(
      remotePanePlacement(snapshot([tab], { projectId: P1, tabId: null }), null),
    ).toMatchObject({
      project: { id: P1 },
      tab: null,
    });
    expect(remotePanePlacement(snapshot([tab], null), null)).toBeNull();
  });

  it("finds the pane that already shows a chat, so it is not opened twice", () => {
    const remote = remoteChat(entry(), P2, agent(S4, P2));
    expect(remote).toEqual({
      machineId: "dashk-machine",
      projectId: P2,
      sessionId: S4,
      owner: "Dashk",
      title: "Chat 14",
    });
    const tab = chatTab(1, null, remote);
    const desk = snapshot([chatTab(2, S1), tab], null);
    expect(remotePaneOf(desk, "dashk-machine", S4)).toEqual({
      projectId: P1,
      tabId: tab.id,
      paneId: tab.nodes[0]!.id,
    });
    expect(remotePaneOf(desk, "other-machine", S4)).toBeNull();
  });
});

describe("names kept with shares", () => {
  it("lists what was shared by its kept names, chats under their workspace", () => {
    const shared = {
      grants: [
        { p: P1, r: "steer" as const },
        { p: P2, s: S4, r: "watch" as const },
        { p: P2, s: S5, r: "steer" as const },
        { p: P2, s: S4, r: "watch" as const },
      ],
      names: {
        workspaces: [
          { projectId: P1, name: "Desk" },
          { projectId: P2, name: "Site" },
        ],
        chats: [
          { projectId: P2, sessionId: S4, name: "Fix the header" },
          { projectId: P2, sessionId: S5, name: "Ship the docs" },
        ],
      },
    };
    expect(keptShares(shared)).toEqual([
      { projectId: P1, name: "Desk", chats: [] },
      {
        projectId: P2,
        name: "Site",
        chats: [
          { id: S4, name: "Fix the header" },
          { id: S5, name: "Ship the docs" },
        ],
      },
    ]);
  });

  it("leaves out what was shared before names were kept, and names from elsewhere", () => {
    expect(keptShares(entry())).toEqual([]);
    expect(
      keptShares({
        grants: [{ p: P2, s: S4, r: "watch" }],
        names: {
          workspaces: [
            { projectId: P1, name: "Not shared" },
            { projectId: P2, name: "Site" },
          ],
          // A chat name kept under another workspace is not this grant's.
          chats: [{ projectId: P1, sessionId: S4, name: "Wrong place" }],
        },
      }),
    ).toEqual([{ projectId: P2, name: "Site", chats: [] }]);
  });
});
