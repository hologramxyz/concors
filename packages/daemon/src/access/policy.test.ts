import { describe, expect, it } from "vitest";
import {
  AgentOperationSchema,
  ClientMessageSchema,
  FileRequestSchema,
  WorkspaceOperationSchema,
  type AgentInfo,
  type ClientMessage,
  type DaemonMessage,
  type ShareRole,
  type WorkspaceSnapshot,
} from "@concors/protocol";

import type { Identity } from "./identity.ts";
import {
  authorize,
  authorizeWorkspaceOperation,
  canOpenPreview,
  canSeeSession,
  filterOutgoing,
  filterSnapshot,
  type AccessWorld,
} from "./policy.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MACHINE = uuid(1);
const EPOCH = uuid(2);
const P1 = uuid(10);
const P2 = uuid(20);
const S1 = uuid(11); // the owner's chat in P1
const S2 = uuid(12); // Dashk's "Only me" chat in P1
const S3 = uuid(21); // a chat in P2
const S4 = uuid(13); // the owner's "Only me" chat in P1
const S5 = uuid(14); // a bot's chat in P1
const T1 = uuid(101); // tab: chat S1
const T2 = uuid(102); // tab: terminal
const T3 = uuid(103); // tab: chat S2
const T4 = uuid(104); // tab: chat S4
const T5 = uuid(105); // tab: empty chat pane
const T6 = uuid(201); // P2 tab: chat S3
const T7 = uuid(106); // the owner's own tab: an empty chat pane
const PANE = (tab: string) => tab.replace("-8000-000000000", "-8000-100000000");
const TERM = uuid(301);
const TERM2 = uuid(302);

const tab = (id: string, profile: "chat" | "shell", sessionId: string | null) => ({
  id,
  name: "Tab",
  root: PANE(id),
  nodes: [{ id: PANE(id), kind: "pane" as const, profile, sessionId }],
});

const SNAPSHOT: WorkspaceSnapshot = {
  schemaVersion: 1,
  machineId: MACHINE,
  epoch: EPOCH,
  revision: 7,
  terminalProfiles: [],
  projects: [
    {
      id: P1,
      name: "Concors site",
      directory: "/srv/site",
      version: 3,
      tabs: [
        tab(T1, "chat", S1),
        tab(T2, "shell", TERM),
        tab(T3, "chat", S2),
        tab(T4, "chat", S4),
        tab(T5, "chat", null),
        tab(T7, "chat", null),
      ],
      pins: [
        { id: uuid(401), kind: "file", path: "docs/plan.md" },
        { id: uuid(402), kind: "file", path: ".env" },
      ],
    },
    { id: P2, name: "Ava", directory: "/srv/ava", version: 1, tabs: [tab(T6, "chat", S3)] },
  ],
  supervisor: { id: uuid(900), name: "Supervisor", directory: "/srv", version: 1, tabs: [] },
  closedProjects: [],
  selection: { projectId: P2, tabId: T6 },
};

const TONG = { id: "u-tong", name: "Tong", owner: true as const };
const DASHK = { id: "u-dashk", name: "Dashk" };

function agent(id: string, projectId: string, extra: Partial<AgentInfo> = {}): AgentInfo {
  return {
    id,
    projectId,
    provider: "claude",
    name: "Chat",
    directory: "/srv/site",
    model: null,
    threadId: null,
    turnId: null,
    status: "idle",
    error: null,
    startedAt: "2026-12-01T00:00:00.000Z",
    turnStartedAt: null,
    updatedAt: "2026-12-01T00:00:00.000Z",
    revision: 1,
    pending: [],
    attention: null,
    settings: { model: null, effort: null, mode: "default" },
    ...extra,
  };
}

const AGENTS = new Map<string, AgentInfo>([
  [S1, agent(S1, P1, { createdBy: TONG })],
  [S2, agent(S2, P1, { createdBy: DASHK, onlyMe: true })],
  [S3, agent(S3, P2)],
  [S4, agent(S4, P1, { createdBy: TONG, onlyMe: true })],
  [S5, agent(S5, P1, { botId: uuid(950) })],
]);

const world: AccessWorld = {
  snapshot: () => SNAPSHOT,
  agent: (id) => AGENTS.get(id),
  terminalProject: (id) => (id === TERM ? P1 : id === TERM2 ? P2 : undefined),
  // Dashk made the tabs the matrix acts on; T7 nobody claimed, so it is the owner's.
  tabOwner: (id) => ([T1, T2, T3, T5].includes(id) ? "u-dashk" : undefined),
};

const owner: Identity = { person: TONG, owner: true, grants: [] };
const guest = (role: ShareRole, person = DASHK): Identity => ({
  person,
  owner: false,
  grants: [
    { p: P1, r: role },
    // Something elsewhere, so a refusal in P1 is about P1.
    { p: P2, s: S3, r: "watch" },
  ],
});
const outsider: Identity = { person: DASHK, owner: false, grants: [{ p: P2, r: "admin" }] };

/** `any`: machine-wide, for anyone something is shared with, whatever and wherever. */
type Level = "any" | "steer-anywhere" | "watch" | "steer" | "admin" | "owner";
const LEVELS: Record<string, Identity> = {
  outsider,
  watch: guest("watch"),
  steer: guest("steer"),
  admin: guest("admin"),
  owner,
};
const RANK: Record<string, number> = { outsider: 0, watch: 1, steer: 2, admin: 3, owner: 4 };
const NEEDED: Record<Level, number> = {
  any: 0,
  "steer-anywhere": 2,
  watch: 1,
  steer: 2,
  admin: 3,
  owner: 4,
};
/** The outsider is an Admin elsewhere (P2), which is all a machine-wide input asks. */
const expected = (level: string, needed: Level) =>
  needed === "steer-anywhere" && level === "outsider" ? true : RANK[level]! >= NEEDED[needed];

const id = uuid(500);
const fileTarget = (path: string) => ({ projectId: P1, epoch: EPOCH, path });
const ws = (operation: object) => ({
  type: "workspace.command",
  commandId: id,
  epoch: EPOCH,
  operation,
});
const agentOp = (operation: object) => ({ type: "agent.request", requestId: id, operation });

/**
 * Every kind of request a client can send, each with the least a person needs to make it in P1.
 * The test below fails when the protocol gains a request kind this table does not classify.
 */
const CASES: [label: string, message: object, needs: Level][] = [
  ["host.subscribe", { type: "host.subscribe", enabled: true }, "any"],
  ["workspace.subscribe", { type: "workspace.subscribe" }, "any"],
  ["theme.request", { type: "theme.request", requestId: id }, "any"],
  // Layout
  ["selection.set", ws({ kind: "selection.set", projectId: P1, tabId: T1 }), "watch"],
  [
    "terminal-profile.save",
    ws({
      kind: "terminal-profile.save",
      profile: { id: uuid(705), name: "x", command: "zsh", args: [] },
      expectedVersion: null,
    }),
    "owner",
  ],
  [
    "terminal-profile.remove",
    ws({ kind: "terminal-profile.remove", profileId: uuid(705), expectedVersion: 0 }),
    "owner",
  ],
  [
    "project.add",
    ws({ kind: "project.add", projectId: uuid(30), name: "New", directory: "/srv/new" }),
    "owner",
  ],
  ["project.remove", ws({ kind: "project.remove", projectId: P1, expectedVersion: 3 }), "owner"],
  ["project.reopen", ws({ kind: "project.reopen", projectId: P1 }), "owner"],
  ["project.close", ws({ kind: "project.close", projectId: P1, expectedVersion: 3 }), "admin"],
  [
    "project.rename",
    ws({ kind: "project.rename", projectId: P1, expectedVersion: 3, name: "X" }),
    "admin",
  ],
  [
    "artifact.pin",
    ws({
      kind: "artifact.pin",
      projectId: P1,
      expectedVersion: 3,
      pin: { id: uuid(403), kind: "file", path: "a.md" },
    }),
    "steer",
  ],
  [
    "artifact.unpin",
    ws({ kind: "artifact.unpin", projectId: P1, expectedVersion: 3, pinId: uuid(401) }),
    "steer",
  ],
  [
    "tab.create chat",
    ws({
      kind: "tab.create",
      projectId: P1,
      expectedVersion: 3,
      tabId: uuid(600),
      paneId: uuid(601),
      name: "Chat",
      profile: "chat",
    }),
    "steer",
  ],
  [
    "tab.create shell",
    ws({
      kind: "tab.create",
      projectId: P1,
      expectedVersion: 3,
      tabId: uuid(600),
      paneId: uuid(601),
      name: "Shell",
      profile: "shell",
    }),
    "admin",
  ],
  [
    "tab.rename",
    ws({ kind: "tab.rename", projectId: P1, expectedVersion: 3, tabId: T1, name: "X" }),
    "steer",
  ],
  [
    "tab.move",
    ws({ kind: "tab.move", projectId: P1, expectedVersion: 3, tabId: T1, index: 0 }),
    "steer",
  ],
  ["tab.close", ws({ kind: "tab.close", projectId: P1, expectedVersion: 3, tabId: T1 }), "steer"],
  [
    "tab.close terminal tab",
    ws({ kind: "tab.close", projectId: P1, expectedVersion: 3, tabId: T2 }),
    "admin",
  ],
  [
    "tab.transfer",
    ws({ kind: "tab.transfer", projectId: P1, expectedVersion: 3, tabId: T1, targetProjectId: P1 }),
    "steer",
  ],
  [
    "pane.split chat",
    ws({
      kind: "pane.split",
      projectId: P1,
      expectedVersion: 3,
      tabId: T1,
      paneId: PANE(T1),
      newPaneId: uuid(602),
      splitId: uuid(603),
      axis: "horizontal",
      profile: "chat",
    }),
    "steer",
  ],
  [
    "pane.split shell",
    ws({
      kind: "pane.split",
      projectId: P1,
      expectedVersion: 3,
      tabId: T1,
      paneId: PANE(T1),
      newPaneId: uuid(602),
      splitId: uuid(603),
      axis: "horizontal",
      profile: "shell",
    }),
    "admin",
  ],
  [
    "pane.close",
    ws({ kind: "pane.close", projectId: P1, expectedVersion: 3, tabId: T1, paneId: PANE(T1) }),
    "steer",
  ],
  [
    "pane.rename",
    ws({
      kind: "pane.rename",
      projectId: P1,
      expectedVersion: 3,
      tabId: T1,
      paneId: PANE(T1),
      name: "X",
    }),
    "steer",
  ],
  [
    "pane.move",
    ws({
      kind: "pane.move",
      projectId: P1,
      expectedVersion: 3,
      tabId: T1,
      paneId: PANE(T1),
      targetPaneId: PANE(T1),
      placement: "left",
      splitId: uuid(603),
    }),
    "steer",
  ],
  [
    "pane.transfer",
    ws({
      kind: "pane.transfer",
      projectId: P1,
      expectedVersion: 3,
      tabId: T1,
      paneId: PANE(T1),
      targetTabId: uuid(604),
      splitId: uuid(603),
      newTab: true,
    }),
    "steer",
  ],
  [
    "pane.resize",
    ws({
      kind: "pane.resize",
      projectId: P1,
      expectedVersion: 3,
      tabId: T1,
      splitId: uuid(603),
      ratio: 0.5,
    }),
    "steer",
  ],
  [
    "pane.configure chat",
    ws({
      kind: "pane.configure",
      projectId: P1,
      expectedVersion: 3,
      tabId: T5,
      paneId: PANE(T5),
      profile: "chat",
    }),
    "steer",
  ],
  [
    "pane.configure shell",
    ws({
      kind: "pane.configure",
      projectId: P1,
      expectedVersion: 3,
      tabId: T5,
      paneId: PANE(T5),
      profile: "shell",
    }),
    "admin",
  ],
  // Terminals are Admin's
  [
    "terminal start",
    {
      type: "terminal.request",
      requestId: id,
      operation: {
        kind: "start",
        epoch: EPOCH,
        projectId: P1,
        tabId: T2,
        paneId: PANE(T2),
        expectedVersion: 3,
        expectedSessionId: null,
        cols: 80,
        rows: 24,
      },
    },
    "admin",
  ],
  [
    "terminal attach",
    { type: "terminal.request", requestId: id, operation: { kind: "attach", sessionId: TERM } },
    "admin",
  ],
  [
    "terminal detach",
    { type: "terminal.request", requestId: id, operation: { kind: "detach", sessionId: TERM } },
    "admin",
  ],
  [
    "terminal claim",
    {
      type: "terminal.request",
      requestId: id,
      operation: { kind: "claim", sessionId: TERM, cols: 80, rows: 24 },
    },
    "admin",
  ],
  [
    "terminal resize",
    {
      type: "terminal.request",
      requestId: id,
      operation: { kind: "resize", sessionId: TERM, cols: 80, rows: 24 },
    },
    "admin",
  ],
  [
    "terminal stop",
    { type: "terminal.request", requestId: id, operation: { kind: "stop", sessionId: TERM } },
    "admin",
  ],
  [
    "terminal paste-image",
    {
      type: "terminal.request",
      requestId: id,
      operation: {
        kind: "paste-image",
        sessionId: TERM,
        image: { name: "a.png", mime: "image/png", data: "" },
      },
    },
    "admin",
  ],
  [
    "terminal bind",
    {
      type: "terminal.request",
      requestId: id,
      operation: {
        kind: "bind",
        projectId: P1,
        tabId: T2,
        paneId: PANE(T2),
        expectedVersion: 3,
        sessionId: TERM,
      },
    },
    "admin",
  ],
  [
    "terminal list",
    { type: "terminal.request", requestId: id, operation: { kind: "list" } },
    "any",
  ],
  ["terminal.input", { type: "terminal.input", sessionId: TERM, data: "ls\n" }, "admin"],
  // Machine-wide: the owner's
  [
    "project.request",
    { type: "project.request", requestId: id, operation: { kind: "browse", epoch: EPOCH } },
    "owner",
  ],
  [
    "schedule.request",
    { type: "schedule.request", requestId: id, operation: { kind: "list" } },
    "owner",
  ],
  [
    "trigger.request",
    { type: "trigger.request", requestId: id, operation: { kind: "list" } },
    "owner",
  ],
  ["bot.request", { type: "bot.request", requestId: id, operation: { kind: "list" } }, "owner"],
  [
    "supervisor.request",
    { type: "supervisor.request", requestId: id, operation: { kind: "status" } },
    "owner",
  ],
  [
    "resource.request",
    { type: "resource.request", requestId: id, operation: { kind: "processes" } },
    "owner",
  ],
  [
    "provider list",
    { type: "provider.request", requestId: id, operation: { kind: "list" } },
    "any",
  ],
  [
    "provider account",
    {
      type: "provider.request",
      requestId: id,
      operation: { kind: "account", id: "claude", action: { type: "read" } },
    },
    "steer-anywhere",
  ],
  [
    "provider install",
    { type: "provider.request", requestId: id, operation: { kind: "install", id: "claude" } },
    "owner",
  ],
  [
    "provider activate",
    {
      type: "provider.request",
      requestId: id,
      operation: { kind: "activate", engine: "claude", id: null, expectedRevision: 0 },
    },
    "owner",
  ],
  // Files
  [
    "file list",
    { type: "file.request", requestId: id, operation: { kind: "list", ...fileTarget("") } },
    "watch",
  ],
  [
    "file read",
    {
      type: "file.request",
      requestId: id,
      operation: { kind: "read", ...fileTarget("src/app.ts") },
    },
    "watch",
  ],
  [
    "file read secret",
    { type: "file.request", requestId: id, operation: { kind: "read", ...fileTarget(".env") } },
    "admin",
  ],
  [
    "file download secret",
    {
      type: "file.request",
      requestId: id,
      operation: { kind: "download", ...fileTarget("deploy/id_ed25519") },
    },
    "admin",
  ],
  [
    "file preview",
    { type: "file.request", requestId: id, operation: { kind: "preview", ...fileTarget("a.png") } },
    "watch",
  ],
  [
    "file write page",
    {
      type: "file.request",
      requestId: id,
      operation: {
        kind: "write",
        ...fileTarget("docs/plan.md"),
        content: "x",
        expectedRevision: "0".repeat(64),
      },
    },
    "steer",
  ],
  [
    "file write code",
    {
      type: "file.request",
      requestId: id,
      operation: {
        kind: "write",
        ...fileTarget("src/app.ts"),
        content: "x",
        expectedRevision: "0".repeat(64),
      },
    },
    "admin",
  ],
  [
    "file write secret",
    {
      type: "file.request",
      requestId: id,
      operation: {
        kind: "write",
        ...fileTarget(".env.local"),
        content: "x",
        expectedRevision: "0".repeat(64),
      },
    },
    "admin",
  ],
  [
    "file create page",
    {
      type: "file.request",
      requestId: id,
      operation: { kind: "create", ...fileTarget("notes.md"), entryKind: "file" },
    },
    "steer",
  ],
  [
    "file create folder",
    {
      type: "file.request",
      requestId: id,
      operation: { kind: "create", ...fileTarget("notes"), entryKind: "directory" },
    },
    "admin",
  ],
  [
    "file editing page",
    {
      type: "file.request",
      requestId: id,
      operation: { kind: "editing", ...fileTarget("docs/plan.csv"), editing: true },
    },
    "steer",
  ],
  [
    "file editing code",
    {
      type: "file.request",
      requestId: id,
      operation: { kind: "editing", ...fileTarget("src/app.ts"), editing: true },
    },
    "admin",
  ],
  // Chats
  ["agent read", agentOp({ kind: "read", sessionId: S1 }), "watch"],
  ["agent list-messages", agentOp({ kind: "list-messages", sessionId: S1 }), "watch"],
  ["agent seen", agentOp({ kind: "seen", sessionId: S1, attentionId: uuid(700) }), "watch"],
  ["agent open-session", agentOp({ kind: "open-session", sessionId: S1 }), "watch"],
  [
    "agent read-attachment",
    agentOp({ kind: "read-attachment", sessionId: S1, itemId: "x", index: 0 }),
    "watch",
  ],
  [
    "agent child-history",
    agentOp({ kind: "child-history", sessionId: S1, itemId: "x", childId: "y" }),
    "watch",
  ],
  ["agent mcp-status", agentOp({ kind: "mcp-status", sessionId: S1 }), "watch"],
  ["agent provider-catalog", agentOp({ kind: "provider-catalog", sessionId: S1 }), "watch"],
  ["agent send", agentOp({ kind: "send", sessionId: S1, text: "hi" }), "steer"],
  ["agent steer", agentOp({ kind: "steer", sessionId: S1, turnId: "t", text: "hi" }), "steer"],
  ["agent queue-add", agentOp({ kind: "queue-add", sessionId: S1, text: "hi" }), "steer"],
  ["agent queue-remove", agentOp({ kind: "queue-remove", sessionId: S1, id: uuid(701) }), "steer"],
  [
    "agent queue-steer",
    agentOp({ kind: "queue-steer", sessionId: S1, id: uuid(701), turnId: "t" }),
    "steer",
  ],
  ["agent queue-pause", agentOp({ kind: "queue-pause", sessionId: S1, paused: true }), "steer"],
  ["agent interrupt", agentOp({ kind: "interrupt", sessionId: S1, turnId: "t" }), "steer"],
  [
    "agent respond",
    agentOp({ kind: "respond", sessionId: S1, pendingId: uuid(702), decision: "accept" }),
    "steer",
  ],
  ["agent command", agentOp({ kind: "command", sessionId: S1, name: "compact" }), "steer"],
  [
    "agent implement-plan",
    agentOp({ kind: "implement-plan", sessionId: S1, itemId: "x", expectedRevision: 1 }),
    "steer",
  ],
  ["agent pin", agentOp({ kind: "pin", sessionId: S1, pinned: true }), "steer"],
  [
    "agent switch-provider",
    agentOp({
      kind: "switch-provider",
      sessionId: S1,
      provider: "codex",
      model: null,
      expectedRevision: 1,
    }),
    "steer",
  ],
  [
    "agent fork-session",
    agentOp({ kind: "fork-session", sessionId: S1, expectedRevision: 1 }),
    "steer",
  ],
  ["agent account", agentOp({ kind: "account", sessionId: S1, action: { type: "read" } }), "steer"],
  ["agent refresh-models", agentOp({ kind: "refresh-models", sessionId: S1 }), "steer"],
  [
    "agent configure model",
    agentOp({
      kind: "configure",
      sessionId: S1,
      settings: { model: "opus", effort: null, mode: "default" },
      expectedRevision: 1,
    }),
    "steer",
  ],
  [
    "agent configure full access",
    agentOp({
      kind: "configure",
      sessionId: S1,
      settings: { model: null, effort: null, mode: "full-access" },
      expectedRevision: 1,
    }),
    "admin",
  ],
  [
    "agent rewind conversation",
    agentOp({
      kind: "rewind",
      sessionId: S1,
      turnId: "t",
      mode: "conversation",
      expectedRevision: 1,
    }),
    "steer",
  ],
  [
    "agent rewind files",
    agentOp({ kind: "rewind", sessionId: S1, turnId: "t", mode: "files", expectedRevision: 1 }),
    "admin",
  ],
  [
    "agent start",
    agentOp({
      kind: "start",
      epoch: EPOCH,
      projectId: P1,
      tabId: T5,
      paneId: PANE(T5),
      expectedVersion: 3,
    }),
    "steer",
  ],
  [
    "agent mcp-auth",
    agentOp({ kind: "mcp-auth", sessionId: S1, server: "x", action: "start" }),
    "admin",
  ],
  ["agent sessions-list", agentOp({ kind: "sessions-list", sessionId: S1 }), "admin"],
  [
    "agent import-session",
    agentOp({ kind: "import-session", sessionId: S1, nativeSessionId: "n", expectedRevision: 1 }),
    "admin",
  ],
  [
    "agent resume-session",
    agentOp({
      kind: "resume-session",
      sessionId: S1,
      provider: "claude",
      nativeSessionId: "n",
      expectedRevision: 1,
    }),
    "admin",
  ],
  ["agent delete", agentOp({ kind: "delete", sessionId: S1 }), "admin"],
  ["agent usage", agentOp({ kind: "usage", sessionId: S1 }), "admin"],
  ["agent move", agentOp({ kind: "move", sessionId: S1, projectId: P1 }), "admin"],
  [
    "agent privacy (not the creator)",
    agentOp({ kind: "privacy", sessionId: S1, onlyMe: true }),
    "owner",
  ],
  // Changes and pull requests
  [
    "changes list",
    { type: "changes.request", requestId: id, operation: { kind: "list", sessionId: S1 } },
    "watch",
  ],
  [
    "changes clear",
    { type: "changes.request", requestId: id, operation: { kind: "clear", sessionId: S1 } },
    "steer",
  ],
  [
    "changes overlap",
    {
      type: "changes.request",
      requestId: id,
      operation: { kind: "overlap", sessionId: S1, overlapId: uuid(703), action: "dismiss" },
    },
    "steer",
  ],
  [
    "changes commit",
    {
      type: "changes.request",
      requestId: id,
      operation: { kind: "commit", sessionId: S1, paths: ["a.ts"], message: "m" },
    },
    "admin",
  ],
  [
    "changes open-pr",
    {
      type: "changes.request",
      requestId: id,
      operation: {
        kind: "open-pr",
        sessionId: S1,
        paths: ["a.ts"],
        message: "m",
        title: "t",
        branch: "b",
      },
    },
    "admin",
  ],
  [
    "changes clear-merged",
    {
      type: "changes.request",
      requestId: id,
      operation: { kind: "clear-merged", sessionId: S1 },
    },
    "admin",
  ],
  [
    "pull-request detail",
    {
      type: "pull-request.request",
      requestId: id,
      operation: { kind: "detail", epoch: EPOCH, projectId: P1, repository: "a/b", number: 1 },
    },
    "watch",
  ],
  [
    "pull-request merge",
    {
      type: "pull-request.request",
      requestId: id,
      operation: {
        kind: "merge",
        epoch: EPOCH,
        projectId: P1,
        repository: "a/b",
        number: 1,
        method: "squash",
        expectedHeadSha: "a".repeat(40),
      },
    },
    "admin",
  ],
  [
    "pull-request close",
    {
      type: "pull-request.request",
      requestId: id,
      operation: { kind: "close", epoch: EPOCH, projectId: P1, repository: "a/b", number: 1 },
    },
    "admin",
  ],
  [
    "pull-request comment",
    {
      type: "pull-request.request",
      requestId: id,
      operation: {
        kind: "comment",
        epoch: EPOCH,
        projectId: P1,
        repository: "a/b",
        number: 1,
        body: "x",
      },
    },
    "admin",
  ],
  // Inputs for a message
  [
    "upload.request",
    { type: "upload.request", requestId: id, operation: { kind: "cancel", uploadId: uuid(704) } },
    "steer-anywhere",
  ],
  [
    "dictation.request",
    { type: "dictation.request", requestId: id, operation: { kind: "status" } },
    "steer-anywhere",
  ],
];

function parse(label: string, message: object): ClientMessage {
  const parsed = ClientMessageSchema.safeParse(message);
  if (!parsed.success) throw new Error(`${label}: ${parsed.error.message}`);
  return parsed.data;
}

describe("authorization matrix", () => {
  for (const [label, raw, needed] of CASES)
    it(`${label}: needs ${needed}`, () => {
      const message = parse(label, raw);
      for (const [level, identity] of Object.entries(LEVELS)) {
        const decision = authorize(identity, message, world);
        expect({ level, allowed: decision.allow }).toEqual({
          level,
          allowed: expected(level, needed),
        });
      }
    });

  it("classifies every request kind the protocol has", () => {
    const covered = new Set(CASES.map(([, raw]) => (raw as { type: string }).type));
    const types = ClientMessageSchema.options.map((option) => option.shape.type.value);
    for (const type of types)
      if (
        !["client.hello", "pull-request.request", "upload.chunk", "dictation.audio"].includes(type)
      )
        expect(covered, type).toContain(type);
    const kinds = (raw: object) => (raw as { operation?: { kind?: string } }).operation?.kind ?? "";
    const agentKinds = new Set(
      CASES.filter(([, raw]) => (raw as { type: string }).type === "agent.request").map(([, raw]) =>
        kinds(raw),
      ),
    );
    for (const option of AgentOperationSchema.options)
      expect(agentKinds, option.shape.kind.value).toContain(option.shape.kind.value);
    const workspaceKinds = new Set(
      CASES.filter(([, raw]) => (raw as { type: string }).type === "workspace.command").map(
        ([, raw]) => kinds(raw),
      ),
    );
    for (const option of WorkspaceOperationSchema.options)
      expect(workspaceKinds, option.shape.kind.value).toContain(option.shape.kind.value);
    const fileKinds = new Set(
      CASES.filter(([, raw]) => (raw as { type: string }).type === "file.request").map(([, raw]) =>
        kinds(raw),
      ),
    );
    for (const option of FileRequestSchema.shape.operation.options)
      if (
        option.shape.kind.value !== "download-range" &&
        option.shape.kind.value !== "locate" &&
        option.shape.kind.value !== "project-icon"
      )
        expect(fileKinds, option.shape.kind.value).toContain(option.shape.kind.value);
  });

  it("keeps machine-wide inputs for people who can send somewhere", () => {
    const watcherOnly: Identity = { person: DASHK, owner: false, grants: [{ p: P1, r: "watch" }] };
    for (const raw of [
      {
        type: "provider.request",
        requestId: id,
        operation: { kind: "account", id: "claude", action: { type: "read" } },
      },
      { type: "upload.request", requestId: id, operation: { kind: "cancel", uploadId: uuid(704) } },
      { type: "dictation.request", requestId: id, operation: { kind: "status" } },
    ])
      expect(authorize(watcherOnly, parse("input", raw), world).allow).toBe(false);
  });

  it("narrows a pull request list to shared workspaces", () => {
    const message = parse("pr list", {
      type: "pull-request.request",
      requestId: id,
      operation: { kind: "list", epoch: EPOCH, projects: [{ projectId: P1 }, { projectId: P2 }] },
    });
    const decision = authorize(guest("watch"), message, world);
    expect(decision.allow).toBe(true);
    expect(decision.allow && decision.message).toMatchObject({
      operation: { projects: [{ projectId: P1 }] },
    });
  });
});

describe("desks", () => {
  const close = (tabId: string) =>
    parse("close", ws({ kind: "tab.close", projectId: P1, expectedVersion: 3, tabId }));
  it("never lets a teammate rearrange the owner's tabs or another teammate's", () => {
    expect(authorize(guest("admin"), close(T7), world)).toMatchObject({ allow: false });
    expect(
      authorize(guest("admin", { id: "u-simone", name: "Simone" }), close(T1), world),
    ).toMatchObject({ allow: false });
    expect(authorize(guest("steer"), close(T1), world).allow).toBe(true);
    expect(authorize(owner, close(T1), world).allow).toBe(true);
    const start = parse(
      "start",
      agentOp({
        kind: "start",
        epoch: EPOCH,
        projectId: P1,
        tabId: T7,
        paneId: PANE(T7),
        expectedVersion: 3,
      }),
    );
    expect(authorize(guest("admin"), start, world).allow).toBe(false);
    expect(authorize(owner, start, world).allow).toBe(true);
  });
});

describe("Only me", () => {
  it("hides a chat from everyone but its creator, the owner included", () => {
    const hidden = AGENTS.get(S2)!;
    expect(canSeeSession(owner, hidden)).toBe(false);
    expect(canSeeSession(guest("admin"), hidden)).toBe(true);
    expect(canSeeSession(guest("admin", { id: "u-simone", name: "Simone" }), hidden)).toBe(false);
    const ownersOwn = AGENTS.get(S4)!;
    expect(canSeeSession(owner, ownersOwn)).toBe(true);
    // The owner on this computer, without a token, is still the owner.
    expect(
      canSeeSession(
        { person: { id: "local", name: "", owner: true }, owner: true, grants: [] },
        ownersOwn,
      ),
    ).toBe(true);
    expect(canSeeSession(guest("admin"), ownersOwn)).toBe(false);
  });

  it("refuses every request on a hidden chat as if it did not exist", () => {
    for (const [identity, session] of [
      [guest("admin", { id: "u-simone", name: "Simone" }), S2],
      [owner, S2],
      [guest("admin"), S4],
    ] as const) {
      for (const operation of [
        { kind: "read", sessionId: session },
        { kind: "send", sessionId: session, text: "hi" },
        { kind: "respond", sessionId: session, pendingId: uuid(702), decision: "accept" },
      ]) {
        const decision = authorize(identity, parse("hidden", agentOp(operation)), world);
        expect(decision).toMatchObject({ allow: false, notFound: true });
      }
    }
  });

  it("lets only the creator change it", () => {
    const set = (sessionId: string) =>
      parse("privacy", agentOp({ kind: "privacy", sessionId, onlyMe: false }));
    expect(authorize(guest("admin"), set(S2), world).allow).toBe(true);
    expect(authorize(owner, set(S4), world).allow).toBe(true);
    expect(authorize(guest("admin"), set(S1), world).allow).toBe(false);
  });

  it("drops hidden chats from lists, states, items and tabs", () => {
    const watcher = guest("watch");
    const list = filterOutgoing(
      watcher,
      { type: "agent.list", agents: [...AGENTS.values()] },
      world,
    );
    // Dashk's own "Only me" chat stays his; the shared P2 session shows too; the bot's does not.
    expect(list?.type === "agent.list" && list.agents.map((a) => a.id)).toEqual([S1, S2, S3]);
    expect(
      filterOutgoing(watcher, { type: "agent.state", agent: AGENTS.get(S4)! }, world),
    ).toBeNull();
    const item = {
      type: "agent.item" as const,
      item: {
        id: "x",
        sessionId: S4,
        turnId: "t",
        position: 0,
        revision: 0,
        kind: "user" as const,
        title: "",
        text: "secret",
        detail: "",
        status: "completed" as const,
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    };
    expect(filterOutgoing(watcher, item, world)).toBeNull();
    expect(filterOutgoing(owner, item, world)).not.toBeNull();
    const ownerView = filterSnapshot(owner, SNAPSHOT, world);
    expect(ownerView.projects[0]!.tabs.map((t) => t.id)).toEqual([T1, T2, T4, T5, T7]);
  });
});

describe("snapshot filtering", () => {
  it("keeps a chat from another machine on its owner's desk, and lets nobody else add one", () => {
    const remote = {
      machineId: "simone-machine",
      projectId: uuid(700),
      sessionId: uuid(701),
      owner: "Simone",
      title: "Signup bug",
    };
    const withRemote: WorkspaceSnapshot = {
      ...SNAPSHOT,
      projects: SNAPSHOT.projects.map((project) =>
        project.id === P1
          ? {
              ...project,
              tabs: project.tabs.map((each) =>
                each.id === T5 ? { ...each, nodes: [{ ...each.nodes[0]!, remote }] } : each,
              ),
            }
          : project,
      ),
    };
    const remoteWorld = { ...world, snapshot: () => withRemote };
    for (const role of ["watch", "steer", "admin"] as const)
      expect(
        filterSnapshot(guest(role), withRemote, remoteWorld).projects[0]!.tabs.map((t) => t.id),
      ).not.toContain(T5);
    expect(
      filterSnapshot(owner, withRemote, remoteWorld).projects[0]!.tabs.map((t) => t.id),
    ).toContain(T5);
    const add = {
      kind: "tab.create" as const,
      projectId: P1,
      expectedVersion: 3,
      tabId: uuid(702),
      paneId: uuid(703),
      name: "Signup bug",
      profile: "chat" as const,
      remote,
    };
    expect(authorizeWorkspaceOperation(guest("admin"), add, remoteWorld)).toMatchObject({
      allow: false,
      reason: "Only the owner of this machine can do that.",
    });
    expect(authorizeWorkspaceOperation(owner, add, remoteWorld).allow).toBe(true);
    const { remote: _remote, ...plain } = add;
    expect(authorizeWorkspaceOperation(guest("steer"), plain, remoteWorld).allow).toBe(true);
  });

  it("shows a Watcher only shared workspaces, without terminals, Supervisor or other people's selection", () => {
    const view = filterSnapshot(guest("watch"), SNAPSHOT, world);
    expect(view.projects.map((p) => p.id)).toEqual([P1, P2]);
    expect(view.projects[0]!.tabs.map((t) => t.id)).toEqual([T1, T3, T5, T7]);
    expect(view.projects[0]!.pins?.map((p) => p.id)).toEqual([uuid(401)]);
    // P2 is shared by one session only: its tab, and no pins.
    expect(view.projects[1]!.tabs.map((t) => t.id)).toEqual([T6]);
    expect(view.supervisor).toBeUndefined();
    expect(view.closedProjects).toBeUndefined();
    expect(view.terminalProfiles).toBeUndefined();
    expect(view.selection).toBeNull();
  });

  it("gives an Admin the terminal tab, and someone outside nothing of P1", () => {
    expect(
      filterSnapshot(guest("admin"), SNAPSHOT, world).projects[0]!.tabs.map((t) => t.id),
    ).toEqual([T1, T2, T3, T5, T7]);
    const simone = guest("admin", { id: "u-simone", name: "Simone" });
    expect(filterSnapshot(simone, SNAPSHOT, world).projects[0]!.tabs.map((t) => t.id)).toEqual([
      T1,
      T2,
      T5,
      T7,
    ]);
    expect(filterSnapshot(outsider, SNAPSHOT, world).projects.map((p) => p.id)).toEqual([P2]);
  });

  it("keeps each teammate's selection their own", () => {
    const view = filterSnapshot(guest("watch"), SNAPSHOT, world, { projectId: P1, tabId: T1 });
    expect(view.selection).toEqual({ projectId: P1, tabId: T1 });
    expect(
      filterSnapshot(outsider, SNAPSHOT, world, { projectId: P1, tabId: T1 }).selection,
    ).toBeNull();
  });

  it("never sends terminals, schedules, webhooks or bots to people without Admin", () => {
    const terminal = {
      id: TERM,
      projectId: P1,
      profile: "shell" as const,
      directory: "/srv/site",
      status: "running" as const,
      exitCode: null,
      error: null,
      startedAt: "2026-12-01T00:00:00.000Z",
      cols: 80,
      rows: 24,
    };
    const messages: DaemonMessage[] = [
      { type: "terminal.state", session: terminal },
      { type: "terminal.output", sessionId: TERM, sequence: 1, data: "secret" } as DaemonMessage,
      { type: "schedule.list", schedules: [] },
      { type: "trigger.list", triggers: [] },
      { type: "bot.list", bots: [] },
    ];
    for (const message of messages)
      expect(filterOutgoing(guest("steer"), message, world)).toBeNull();
    expect(filterOutgoing(guest("admin"), messages[0]!, world)).not.toBeNull();
    expect(
      filterOutgoing(
        guest("admin"),
        { type: "terminal.state", session: { ...terminal, id: TERM2, projectId: P2 } },
        world,
      ),
    ).toBeNull();
    const result = filterOutgoing(
      guest("admin"),
      {
        type: "terminal.result",
        requestId: id,
        outcome: { status: "ok", sessions: [terminal, { ...terminal, id: TERM2, projectId: P2 }] },
      },
      world,
    );
    expect(
      result?.type === "terminal.result" &&
        result.outcome.status === "ok" &&
        result.outcome.sessions.map((s) => s.id),
    ).toEqual([TERM]);
  });

  it("keeps a bot's chat the owner's, even in a shared workspace", () => {
    expect(
      authorize(guest("steer"), parse("bot", agentOp({ kind: "read", sessionId: S5 })), world)
        .allow,
    ).toBe(false);
    expect(
      authorize(
        guest("admin"),
        parse("bot", agentOp({ kind: "send", sessionId: S5, text: "hi" })),
        world,
      ).allow,
    ).toBe(false);
    expect(
      authorize(owner, parse("bot", agentOp({ kind: "send", sessionId: S5, text: "hi" })), world)
        .allow,
    ).toBe(true);
  });

  it("opens a single shared file and nothing next to it", () => {
    const fileOnly: Identity = {
      person: DASHK,
      owner: false,
      grants: [{ p: P1, f: "docs/plan.md", r: "steer" }],
    };
    const file = (kind: string, path: string, extra: object = {}) =>
      parse("file", {
        type: "file.request",
        requestId: id,
        operation: { kind, ...fileTarget(path), ...extra },
      });
    expect(authorize(fileOnly, file("read", "docs/plan.md"), world).allow).toBe(true);
    expect(authorize(fileOnly, file("read", "./docs/plan.md"), world).allow).toBe(true);
    expect(
      authorize(
        fileOnly,
        file("write", "docs/plan.md", { content: "x", expectedRevision: "0".repeat(64) }),
        world,
      ).allow,
    ).toBe(true);
    expect(authorize(fileOnly, file("read", "docs/other.md"), world).allow).toBe(false);
    expect(authorize(fileOnly, file("list", ""), world).allow).toBe(false);
    expect(
      authorize(fileOnly, file("read", "docs/plan.md", { directory: "/etc" }), world).allow,
    ).toBe(false);
    expect(
      authorize(fileOnly, parse("read", agentOp({ kind: "read", sessionId: S1 })), world).allow,
    ).toBe(false);
    expect(filterSnapshot(fileOnly, SNAPSHOT, world).projects[0]).toMatchObject({
      id: P1,
      tabs: [],
    });
  });
});

describe("watch links", () => {
  const viewer: Identity = {
    person: { id: "u-guest", name: "Guest" },
    owner: false,
    grants: [{ p: P1, s: S1, r: "watch" }],
    channel: "link",
  };
  const file = (kind: string, path: string, extra: object = {}) =>
    parse("file", {
      type: "file.request",
      requestId: id,
      operation: { kind, ...fileTarget(path), ...extra },
    });
  it("reads its one chat and nothing else", () => {
    for (const operation of [
      { kind: "read", sessionId: S1 },
      { kind: "list-messages", sessionId: S1 },
      { kind: "child-history", sessionId: S1, itemId: "x", childId: "y" },
    ])
      expect(authorize(viewer, parse("read", agentOp(operation)), world).allow).toBe(true);
    expect(authorize(viewer, parse("w", { type: "workspace.subscribe" }), world).allow).toBe(true);
    // Another chat, even in the same workspace, does not exist for it.
    expect(
      authorize(viewer, parse("other", agentOp({ kind: "read", sessionId: S3 })), world),
    ).toMatchObject({ allow: false, notFound: true });
  });
  it("is refused files, terminal, changes, previews' machine and the composer", () => {
    for (const message of [
      file("read", "docs/plan.md"),
      file("list", ""),
      parse("send", agentOp({ kind: "send", sessionId: S1, text: "hi" })),
      parse("mcp", agentOp({ kind: "mcp-status", sessionId: S1 })),
      parse("changes", {
        type: "changes.request",
        requestId: id,
        operation: { kind: "list", sessionId: S1 },
      }),
      parse("terminals", { type: "terminal.request", requestId: id, operation: { kind: "list" } }),
      parse("host", { type: "host.subscribe", enabled: true }),
      parse("resources", {
        type: "resource.request",
        requestId: id,
        operation: { kind: "processes" },
      }),
      parse("providers", {
        type: "provider.request",
        requestId: id,
        operation: { kind: "list" },
      }),
      parse("selection", ws({ kind: "selection.set", projectId: P1, tabId: T1 })),
    ])
      expect(authorize(viewer, message, world).allow, message.type).toBe(false);
  });
  it("gets only its chat and its own grant: not who is on the machine, nor its load", () => {
    const access: DaemonMessage = {
      type: "access.state",
      you: { id: "u-guest", name: "Guest" },
      owner: false,
      grants: [{ p: P1, s: S1, r: "watch" }],
      machineOwner: TONG,
      present: [TONG, DASHK],
      members: [{ person: DASHK, grants: [{ p: P1, r: "steer" }] }],
    };
    const usage = {
      type: "host.usage",
      usage: { sampledAt: 1, cpuPercent: 10, memoryBytes: 1, memoryTotalBytes: 2 },
    } as unknown as DaemonMessage;
    expect(filterOutgoing(viewer, access, world)).toEqual({
      ...access,
      present: [],
      members: [],
    });
    expect(filterOutgoing(viewer, usage, world)).toBeNull();
    // A teammate's own connection still hears both.
    expect(filterOutgoing(guest("watch"), access, world)).toBe(access);
    expect(filterOutgoing(guest("watch"), usage, world)).toBe(usage);
  });
  it("is sent no pages being edited and no artifacts", () => {
    const activity: DaemonMessage = {
      type: "file.activity",
      editing: [
        { projectId: P1, path: "docs/plan.md", person: TONG, since: "2026-12-01T00:00:00.000Z" },
      ],
      origins: [
        { projectId: P1, path: "docs/plan.md", sessionId: S1, at: "2026-12-01T00:00:00.000Z" },
      ],
    };
    expect(filterOutgoing(viewer, activity, world)).toMatchObject({ editing: [], origins: [] });
    const { pins } = filterSnapshot(viewer, SNAPSHOT, world).projects[0] ?? {};
    expect(pins).toBeUndefined();
  });
});

describe("file activity", () => {
  const activity: DaemonMessage = {
    type: "file.activity",
    editing: [
      { projectId: P1, path: "docs/plan.md", person: TONG, since: "2026-12-01T00:00:00.000Z" },
      { projectId: P1, path: ".env", person: TONG, since: "2026-12-01T00:00:00.000Z" },
      { projectId: P2, path: "notes.md", person: TONG, since: "2026-12-01T00:00:00.000Z" },
    ],
    origins: [
      { projectId: P1, path: "docs/plan.md", sessionId: S1, at: "2026-12-01T00:00:00.000Z" },
      // Dashk's Only me chat wrote this: nobody else learns that chat exists.
      { projectId: P1, path: "docs/secret-plan.md", sessionId: S2, at: "2026-12-01T00:00:00.000Z" },
      { projectId: P2, path: "notes.md", sessionId: S3, at: "2026-12-01T00:00:00.000Z" },
    ],
  };
  it("names edits and origins only of files and chats the person may see", () => {
    const watcher: Identity = { person: DASHK, owner: false, grants: [{ p: P1, r: "watch" }] };
    expect(filterOutgoing(watcher, activity, world)).toEqual({
      type: "file.activity",
      editing: [activity.type === "file.activity" ? activity.editing[0] : null],
      origins: [
        { projectId: P1, path: "docs/plan.md", sessionId: S1, at: "2026-12-01T00:00:00.000Z" },
        {
          projectId: P1,
          path: "docs/secret-plan.md",
          sessionId: S2,
          at: "2026-12-01T00:00:00.000Z",
        },
      ],
    });
    const simone: Identity = {
      person: { id: "u-simone", name: "Simone" },
      owner: false,
      grants: [{ p: P1, r: "steer" }],
    };
    const seen = filterOutgoing(simone, activity, world);
    expect(
      seen?.type === "file.activity" && seen.origins.map((origin) => origin.sessionId),
    ).toEqual([S1]);
    const ownerView = filterOutgoing(owner, activity, world);
    expect(
      ownerView?.type === "file.activity" && ownerView.origins.map((origin) => origin.sessionId),
    ).toEqual([S1, S3]);
  });
});

describe("previews", () => {
  // S3 runs in its own folder of P2; S1 in P1's folder.
  const withFolders: AccessWorld = {
    ...world,
    agent: (id) =>
      id === S3 ? agent(S3, P2, { directory: "/srv/ava/worktrees/fix" }) : AGENTS.get(id),
  };
  const person = (grants: Identity["grants"]): Identity => ({
    person: DASHK,
    owner: false,
    grants,
  });

  it("opens every preview to the owner, even one whose folder is unknown", () => {
    expect(canOpenPreview(owner, "/somewhere/else", world)).toBe(true);
    expect(canOpenPreview(owner, null, world)).toBe(true);
  });

  it("opens a preview of a shared workspace at any role, and nothing outside it", () => {
    for (const role of ["watch", "steer", "admin"] as const) {
      const someone = person([{ p: P1, r: role }]);
      expect(canOpenPreview(someone, "/srv/site", world)).toBe(true);
      expect(canOpenPreview(someone, "/srv/site/apps/web", world)).toBe(true);
      expect(canOpenPreview(someone, "/srv/ava", world)).toBe(false);
      expect(canOpenPreview(someone, "/srv/site-old", world)).toBe(false);
      expect(canOpenPreview(someone, "/home/tong", world)).toBe(false);
      expect(canOpenPreview(someone, null, world)).toBe(false);
    }
  });

  it("opens a preview in a shared chat's folder, not the rest of its workspace", () => {
    const someone = person([{ p: P2, s: S3, r: "watch" }]);
    expect(canOpenPreview(someone, "/srv/ava/worktrees/fix", withFolders)).toBe(true);
    expect(canOpenPreview(someone, "/srv/ava/worktrees/fix/web", withFolders)).toBe(true);
    expect(canOpenPreview(someone, "/srv/ava", withFolders)).toBe(false);
    expect(canOpenPreview(someone, "/srv/ava/worktrees/other", withFolders)).toBe(false);
  });

  it("never through a chat they cannot see: someone else's Only me, a bot's, or a file grant", () => {
    const simone = { person: { id: "u-simone", name: "Simone" }, owner: false, grants: [] };
    expect(
      canOpenPreview({ ...simone, grants: [{ p: P1, s: S2, r: "admin" }] }, "/srv/site", world),
    ).toBe(false);
    expect(
      canOpenPreview({ ...simone, grants: [{ p: P1, s: S5, r: "admin" }] }, "/srv/site", world),
    ).toBe(false);
    expect(
      canOpenPreview(
        { ...simone, grants: [{ p: P1, f: "docs/plan.md", r: "admin" }] },
        "/srv/site",
        world,
      ),
    ).toBe(false);
    // A grant naming a chat in another workspace than the chat's own opens nothing.
    expect(
      canOpenPreview({ ...simone, grants: [{ p: P2, s: S1, r: "watch" }] }, "/srv/site", world),
    ).toBe(false);
  });

  it("closes again once the grant is gone", () => {
    expect(canOpenPreview(person([{ p: P1, r: "watch" }]), "/srv/site", world)).toBe(true);
    expect(canOpenPreview(person([]), "/srv/site", world)).toBe(false);
  });
});

// Session cards and push notifications both follow every chat's state and nothing else.
describe.each(["cards", "attention"] as const)("the %s channel", (channel) => {
  const cards: Identity = {
    person: { id: `concors-${channel}`, name: channel },
    owner: false,
    grants: [],
    channel,
  };

  it("may only say hello and subscribe", () => {
    for (const [label, message] of CASES) {
      const allowed = authorize(cards, ClientMessageSchema.parse(message), world).allow;
      expect(allowed, label).toBe(label === "client.hello" || label === "workspace.subscribe");
    }
  });

  it("reads every chat's state, Only me ones included, and nothing else", () => {
    const hidden = AGENTS.get(S2)!;
    expect(filterOutgoing(cards, { type: "agent.state", agent: hidden }, world)).not.toBeNull();
    const list = filterOutgoing(cards, { type: "agent.list", agents: [...AGENTS.values()] }, world);
    expect(list?.type === "agent.list" && list.agents.map((a) => a.id)).toContain(S2);
    // Workspace names, for the names kept with shares, and nothing else of the layout.
    const names = filterOutgoing(cards, { type: "workspace.snapshot", snapshot: SNAPSHOT }, world);
    expect(names?.type === "workspace.snapshot" && names.snapshot.projects).toEqual(
      SNAPSHOT.projects.map((project) => ({
        id: project.id,
        name: project.name,
        directory: "/",
        version: project.version,
        tabs: [],
      })),
    );
    expect(names?.type === "workspace.snapshot" && names.snapshot.supervisor).toBeUndefined();
    expect(
      filterOutgoing(
        cards,
        {
          type: "agent.item",
          item: {
            id: "prompt:1",
            sessionId: S2,
            turnId: null,
            kind: "user",
            title: "",
            text: "private",
            detail: "",
            status: "completed",
            position: 1,
          },
        } as unknown as DaemonMessage,
        world,
      ),
    ).toBeNull();
  });

  it("is not who the owner's devices are: they still never see a teammate's Only me chat", () => {
    expect(canSeeSession(owner, AGENTS.get(S2)!)).toBe(false);
    expect(canSeeSession(owner, AGENTS.get(S4)!)).toBe(true);
  });
});

describe("previews and the gateway's own channels", () => {
  const withFolders: AccessWorld = {
    ...world,
    agent: (id) =>
      id === S3 ? agent(S3, P2, { directory: "/srv/ava/worktrees/fix" }) : AGENTS.get(id),
  };
  const as = (channel: Identity["channel"]): Identity => ({
    person: DASHK,
    owner: false,
    grants: [{ p: P2, s: S3, r: "watch" }],
    ...(channel ? { channel } : {}),
  });

  it("never opens a preview to a watch link, cards or direct message connection", () => {
    // The same grant opens the chat's preview for a person, but not through a link or the gateway.
    expect(canOpenPreview(as(undefined), "/srv/ava/worktrees/fix", withFolders)).toBe(true);
    for (const channel of ["link", "cards", "dm"] as const)
      expect(canOpenPreview(as(channel), "/srv/ava/worktrees/fix", withFolders), channel).toBe(
        false,
      );
  });

  it("keeps which chat started a preview from anyone but the owner", () => {
    const processes = {
      type: "resource.result",
      requestId: "r1",
      outcome: {
        status: "processes",
        snapshot: {
          sampledAt: 1,
          warnings: [],
          processes: [
            {
              id: "1:1",
              pid: 1,
              parentPid: 0,
              name: "vite",
              directory: "/srv/site",
              projectId: P1,
              memoryBytes: 1,
              cpuPercent: 0,
              state: "sleeping",
              ports: [5173],
              previews: [{ port: 5173, protocol: "http", sessionId: S1 }],
              startedAt: 1,
              stopBlocked: null,
            },
          ],
        },
      },
    } as unknown as DaemonMessage;
    expect(filterOutgoing(owner, processes, world)).toBe(processes);
    for (const channel of [undefined, "link", "cards", "dm"] as const)
      expect(
        filterOutgoing({ ...as(channel), grants: [{ p: P1, r: "admin" }] }, processes, world),
        String(channel),
      ).toBeNull();
  });

  it("sends a cards connection no page activity, and a link none either", () => {
    const activity = {
      type: "file.activity",
      editing: [],
      origins: [{ projectId: P1, path: "plan.md", sessionId: S1, at: "2026-12-02T00:00:00.000Z" }],
    } as DaemonMessage;
    expect(filterOutgoing(as("cards"), activity, world)).toBeNull();
    expect(filterOutgoing(as("link"), activity, world)).toEqual({
      ...activity,
      editing: [],
      origins: [],
    });
  });
});

describe("secret files in chats and changes", () => {
  const changedAt = "2026-12-03T00:00:00.000Z";
  const listed = {
    type: "changes.result",
    requestId: id,
    outcome: {
      status: "listed",
      changes: {
        sessionId: S1,
        root: "/srv/site",
        branch: "main",
        defaultBranch: "main",
        gitHub: false,
        message: "Edit",
        more: 0,
        files: [
          { path: "src/app.ts", status: "modified", added: 1, removed: 0, changedAt, diff: "+a" },
          {
            path: ".env",
            status: "modified",
            added: 1,
            removed: 1,
            changedAt,
            diff: "-A=1\n+A=2",
            truncated: true,
          },
          {
            path: "config/settings.json",
            from: "config/.env.local",
            status: "renamed",
            added: 0,
            removed: 0,
            changedAt,
            diff: "+B=1",
          },
        ],
      },
    },
  } as DaemonMessage;
  const files = (identity: Identity) => {
    const result = filterOutgoing(identity, listed, world);
    return result?.type === "changes.result" && result.outcome.status === "listed"
      ? result.outcome.changes.files
      : [];
  };

  it("keeps secret files' diffs in changes for Admins, with path and counts for everyone", () => {
    for (const role of ["watch", "steer"] as const) {
      const seen = files(guest(role));
      expect(seen.map((file) => file.path)).toEqual(["src/app.ts", ".env", "config/settings.json"]);
      expect(seen.map((file) => file.diff)).toEqual(["+a", "", ""]);
      expect(seen[1]).toMatchObject({ added: 1, removed: 1 });
      expect(seen[1]).not.toHaveProperty("truncated");
    }
    expect(filterOutgoing(guest("admin"), listed, world)).toEqual(listed);
    expect(filterOutgoing(owner, listed, world)).toBe(listed);
  });

  const step = {
    id: "edit-1",
    sessionId: S1,
    turnId: "t1",
    position: 1,
    revision: 0,
    kind: "tool" as const,
    title: "Edit files",
    text: "File changes",
    detail: '{"changes":[{"path":".env","diff":"+A=2"}]}',
    presentation: {
      type: "files" as const,
      fileOperation: "edit" as const,
      output: "A=2",
      files: [
        { path: "/srv/site/.env", diff: "+A=2" },
        { path: "/srv/site/src/app.ts", diff: "+a" },
      ],
    },
    status: "completed" as const,
    createdAt: changedAt,
  };

  it("keeps a chat step's secret contents for Admins and the owner", () => {
    const message: DaemonMessage = { type: "agent.item", item: step };
    const seen = filterOutgoing(guest("watch"), message, world);
    expect(seen?.type === "agent.item" && seen.item).toMatchObject({
      detail: "",
      presentation: {
        files: [
          { path: "/srv/site/.env", diff: "" },
          { path: "/srv/site/src/app.ts", diff: "+a" },
        ],
      },
    });
    expect(seen?.type === "agent.item" && seen.item.presentation).not.toHaveProperty("output");
    expect(filterOutgoing(guest("admin"), message, world)).toBe(message);
    expect(filterOutgoing(owner, message, world)).toBe(message);
    const plain = {
      ...step,
      presentation: { ...step.presentation, files: [step.presentation.files[1]!] },
    };
    const ordinary: DaemonMessage = { type: "agent.item", item: plain };
    expect(filterOutgoing(guest("watch"), ordinary, world)).toBe(ordinary);
  });

  it("does the same for a chat read back as a whole", () => {
    const read = {
      type: "agent.result",
      requestId: id,
      outcome: {
        status: "ok",
        conversation: { agent: AGENTS.get(S1)!, items: [step], hasMore: false },
        childItems: [step],
      },
    } as DaemonMessage;
    const seen = filterOutgoing(guest("steer"), read, world);
    const outcome = seen?.type === "agent.result" && seen.outcome.status === "ok" && seen.outcome;
    expect(outcome && outcome.conversation.items[0]?.presentation?.files?.[0]?.diff).toBe("");
    expect(outcome && outcome.childItems?.[0]?.detail).toBe("");
    expect(filterOutgoing(guest("admin"), read, world)).toEqual(read);
  });
});

describe("removed chats", () => {
  const removed: DaemonMessage = {
    type: "agent.list",
    agents: [],
    retired: [
      { id: S1, projectId: P1, name: "Pricing", createdBy: TONG },
      { id: S2, projectId: P1, name: "Dashk's notes", createdBy: DASHK, onlyMe: true },
      { id: S4, projectId: P1, name: "Tong's notes", createdBy: TONG, onlyMe: true },
      { id: S5, projectId: P1, name: "Release bot", botId: uuid(950) },
      { id: S3, projectId: P2, name: "Ava" },
    ],
  };
  const names = (identity: Identity) => {
    const list = filterOutgoing(identity, removed, world);
    return list?.type === "agent.list" ? list.retired?.map((agent) => agent.name) : null;
  };
  it("sends retired chat names only for chats the person could see", () => {
    expect(names(owner)).toEqual(["Pricing", "Tong's notes", "Release bot", "Ava"]);
    expect(names(guest("watch"))).toEqual(["Pricing", "Dashk's notes", "Ava"]);
    // A grant on one chat, or one file, in the workspace names nothing else in it.
    const oneChat: Identity = {
      person: DASHK,
      owner: false,
      grants: [{ p: P2, s: S3, r: "watch" }],
    };
    expect(names(oneChat)).toEqual(["Ava"]);
    const oneFile: Identity = {
      person: DASHK,
      owner: false,
      grants: [{ p: P1, f: "docs/plan.md", r: "admin" }],
    };
    expect(names(oneFile)).toEqual([]);
  });
});

describe("refused requests", () => {
  it("tells a teammate why an owner's request was refused, and sends nothing else", () => {
    for (const type of ["resource", "supervisor", "schedule", "trigger"]) {
      const refused = {
        type: `${type}.result`,
        requestId: id,
        outcome: { status: "error", message: "Only the owner of this machine can do that." },
      } as DaemonMessage;
      expect(filterOutgoing(guest("watch"), refused, world), type).toBe(refused);
    }
    const processes = {
      type: "resource.result",
      requestId: id,
      outcome: { status: "processes", snapshot: { sampledAt: 1, warnings: [], processes: [] } },
    } as unknown as DaemonMessage;
    expect(filterOutgoing(guest("admin"), processes, world)).toBeNull();
    expect(filterOutgoing(owner, processes, world)).toBe(processes);
  });
});

describe("commands and secret files need an Admin to approve", () => {
  const pending = (n: number, adminOnly?: "command" | "secret") => ({
    id: uuid(n),
    turnId: "turn-1",
    kind: "approval" as const,
    title: "Allow?",
    summary: "",
    detail: "",
    decisions: ["accept" as const, "decline" as const],
    questions: [],
    ...(adminOnly ? { adminOnly } : {}),
  });
  const ORDINARY = uuid(801),
    COMMAND = uuid(802),
    SECRET = uuid(803);
  const asking = agent(S1, P1, {
    createdBy: TONG,
    status: "needs_input",
    pending: [pending(801), pending(802, "command"), pending(803, "secret")],
  });
  const here: AccessWorld = { ...world, agent: (id) => (id === S1 ? asking : world.agent(id)) };
  const respond = (pendingId: string) =>
    ClientMessageSchema.parse(
      agentOp({ kind: "respond", sessionId: S1, pendingId, decision: "accept" }),
    );

  it("lets Steer approve ordinary steps", () => {
    expect(authorize(guest("steer"), respond(ORDINARY), here).allow).toBe(true);
  });

  it("refuses Steer a command, in plain words", () => {
    expect(authorize(guest("steer"), respond(COMMAND), here)).toEqual({
      allow: false,
      reason: "Only an Admin can allow commands in this chat.",
    });
  });

  it("refuses Steer a secret file, in plain words", () => {
    expect(authorize(guest("steer"), respond(SECRET), here)).toEqual({
      allow: false,
      reason: "Only an Admin can allow secret files in this chat.",
    });
  });

  it("lets an Admin and the owner approve every one", () => {
    for (const identity of [guest("admin"), owner])
      for (const pendingId of [ORDINARY, COMMAND, SECRET])
        expect(authorize(identity, respond(pendingId), here).allow).toBe(true);
  });

  it("keeps Watch from answering any, as before", () => {
    for (const pendingId of [ORDINARY, COMMAND, SECRET])
      expect(authorize(guest("watch"), respond(pendingId), here)).toMatchObject({
        allow: false,
        reason: "You can watch here. Ask for Steer to do that.",
      });
  });

  it("gives Admin on one chat the same say as Admin on its workspace", () => {
    const chatAdmin: Identity = {
      person: DASHK,
      owner: false,
      grants: [
        { p: P1, r: "steer" },
        { p: P1, s: S1, r: "admin" },
      ],
    };
    expect(authorize(chatAdmin, respond(COMMAND), here).allow).toBe(true);
  });
});
