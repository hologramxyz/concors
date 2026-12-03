import {
  AGENT_PIN_DELETE_CAPABILITY,
  AGENT_USAGE_CAPABILITY,
  DICTATION_CAPABILITY,
  PULL_REQUEST_ACTIONS_CAPABILITY,
  PULL_REQUEST_STATES_CAPABILITY,
  PULL_REQUESTS_CAPABILITY,
  SCHEDULES_CAPABILITY,
  SESSION_CHANGES_CAPABILITY,
  parseClientMessage,
  applyWorkspaceOperation,
  nextWorkspaceTabName,
  WorkspaceOperationError,
  AgentInfoSchema,
  type DaemonMessage,
  type AgentOperation,
  type AgentItem,
  type AgentInfo,
  type TerminalInfo,
  type ProjectSetup,
} from "@concors/protocol";
import { MachineIconSchema, type Machine, type SshKey } from "@concors/api-client";
import type { WebSocketLike } from "@concors/daemon-client";
import { newRequestId } from "@concors/client-core";
import { applyDemoSchedule, demoPullRequests, demoScheduleOutcome, demoSchedules } from "./pages";
import { demoResources } from "./resources";
import { demoSessionChanges, SESSION_CHANGES_FLAG } from "./changes";
import { demoDirectMessages, demoTeam, DIRECT_MESSAGES_FLAG } from "./direct-messages";
import { CHANNELS_FLAG, demoChannels } from "./channels";
import { storeCaptureDemo } from "./store-capture";
import {
  demoAgent,
  demoItems,
  demoMachine,
  demoMe,
  demoPlanUsage,
  demoTerminal,
  demoWorkspace,
  ids,
  SIDEBAR_TREE_FLAG,
  sidebarTreeDemo,
  TERMINAL_PROFILE_FLAG,
  demoTerminalProfiles,
} from "./fixtures";

const DEMO_DICTATION = "This is a simulated dictation.";

interface Conversation {
  agent: AgentInfo;
  items: AgentItem[];
  timer?: ReturnType<typeof setInterval>;
}
interface TerminalState {
  session: TerminalInfo;
  sequence: number;
  output: string;
  owner: string | null;
}
/** Shows a teammate's machine under "Shared with you" (`?demo-shared`). */
export const SHARED_WITH_ME_FLAG = "demo-shared";
const demoSharedMachine = {
  machine: {
    id: "demo-dashk-machine",
    name: "Dashk box",
    icon: null,
    hostname: "dashk.demo.concors.invalid",
    connection: "direct",
    status: "running",
    organizationId: "demo-team",
  },
  owner: { userId: "demo-dashk", name: "Dashk" },
  grants: [
    { p: "00000000-0000-4000-8000-0000000000d1", r: "steer" },
    {
      p: "00000000-0000-4000-8000-0000000000d2",
      s: "00000000-0000-4000-8000-0000000000e1",
      r: "watch",
    },
  ],
  names: {
    workspaces: [
      { projectId: "00000000-0000-4000-8000-0000000000d1", name: "Ava Studio" },
      { projectId: "00000000-0000-4000-8000-0000000000d2", name: "Launch site" },
    ],
    chats: [
      {
        projectId: "00000000-0000-4000-8000-0000000000d2",
        sessionId: "00000000-0000-4000-8000-0000000000e1",
        name: "Release notes",
      },
    ],
  },
};
/** Whether the page asked for one of the demo's opt-in extras, such as `SIDEBAR_TREE_FLAG`. */
const requested = (flag: string) =>
  typeof location !== "undefined" && new URLSearchParams(location.search).has(flag);
/** In-memory fixture: all actions are simulated, including files, processes, machines and billing. */
export function createDemoServer({
  sidebarTree = requested(SIDEBAR_TREE_FLAG),
  terminalProfile = requested(TERMINAL_PROFILE_FLAG),
  sessionChanges = requested(SESSION_CHANGES_FLAG),
  directMessages = requested(DIRECT_MESSAGES_FLAG),
  channels = requested(CHANNELS_FLAG),
  sharedWithMe = requested(SHARED_WITH_ME_FLAG),
  storeCapture = process.env.EXPO_PUBLIC_STORE_CAPTURE === "true",
} = {}) {
  const resources = demoResources();
  // Channels live in a team, so they bring the demo's team and its direct messages along.
  const messages = directMessages || channels ? demoDirectMessages() : null;
  const channelDemo = channels ? demoChannels() : null;
  const capture = storeCapture ? storeCaptureDemo() : null;
  const tree = sidebarTree ? sidebarTreeDemo() : null;
  let workspace = structuredClone(capture?.workspace ?? tree?.workspace ?? demoWorkspace);
  if (terminalProfile) workspace.terminalProfiles = structuredClone(demoTerminalProfiles);
  const conversations = new Map<string, Conversation>([
    [
      ids.agent,
      {
        agent: structuredClone(capture?.agent ?? demoAgent),
        items: structuredClone(capture?.items ?? demoItems),
      },
    ],
  ]);
  const terminals = new Map<string, TerminalState>([
    [
      ids.terminal,
      {
        session: structuredClone(demoTerminal),
        sequence: 0,
        output:
          capture?.terminalOutput ??
          "\x1b[36mConcors demo terminal\x1b[0m\r\nCommands are simulated in this preview.\r\n\r\n~/concors $ ",
        owner: null,
      },
    ],
  ]);
  const changes = sessionChanges ? demoSessionChanges(ids.agent, demoAgent.name ?? "") : null;
  const main = conversations.get(ids.agent);
  if (changes && main) main.agent.changes = changes.summary();
  for (const chat of tree?.chats ?? []) conversations.set(chat.agent.id, chat);
  for (const chat of capture?.chats ?? []) conversations.set(chat.agent.id, chat);
  for (const session of tree?.terminals ?? [])
    terminals.set(session.id, {
      session,
      sequence: 0,
      output: "~/concors $ pnpm dev\r\n",
      owner: null,
    });
  const setups = new Map<string, ProjectSetup>();
  const sockets = new Set<DemoSocket>();
  const replies = new Map<string, DaemonMessage>();
  const machines: Machine[] = [structuredClone(demoMachine)];
  let keys: SshKey[] = [];
  let schedules = demoSchedules();
  const broadcast = (message: DaemonMessage) => {
    for (const socket of sockets) socket.emit(message);
  };
  const snapshot = () => broadcast({ type: "workspace.snapshot", snapshot: workspace });
  /** Fails a working chat a moment after the app subscribes, so it shows as a new failure. */
  const failSoon = (id: string) =>
    setTimeout(() => {
      const conversation = conversations.get(id);
      if (conversation?.agent.status !== "working") return;
      conversation.agent = {
        ...conversation.agent,
        status: "failed",
        error: "The test run exited with code 1.",
        updatedAt: new Date().toISOString(),
        revision: conversation.agent.revision + 1,
      };
      broadcast({ type: "agent.state", agent: conversation.agent });
    }, 1_000);
  const state = (conversation: Conversation) => {
    conversation.agent = {
      ...conversation.agent,
      revision: conversation.agent.revision + 1,
      updatedAt: new Date().toISOString(),
    };
    broadcast({ type: "agent.state", agent: conversation.agent });
  };
  const complete = (conversation: Conversation) => {
    clearInterval(conversation.timer);
    conversation.agent = {
      ...conversation.agent,
      status: "done",
      pending: [],
      turnStartedAt: null,
      attention: {
        id: newRequestId(),
        kind: "done",
        createdAt: new Date().toISOString(),
        seen: false,
      },
    };
    state(conversation);
  };
  const findPane = (projectId: string, tabId: string, paneId: string) => {
    const project = workspace.projects.find((item) => item.id === projectId);
    const tab = project?.tabs.find((item) => item.id === tabId);
    const pane = tab?.nodes.find((item) => item.id === paneId);
    if (!project || !tab || !pane || pane.kind !== "pane") throw new Error("Pane not found");
    return { project, tab, pane };
  };
  /** Opens the chat in a new tab of its workspace, unless a tab shows it already. */
  const showInTab = (agent: AgentInfo) => {
    const project = workspace.projects.find((item) => item.id === agent.projectId);
    if (!project) throw new Error("The agent's workspace is unavailable");
    if (
      project.tabs.some((tab) =>
        tab.nodes.some((node) => node.kind === "pane" && node.sessionId === agent.id),
      )
    )
      return;
    const tabId = newRequestId(),
      paneId = newRequestId();
    workspace = applyWorkspaceOperation(workspace, {
      kind: "tab.create",
      projectId: project.id,
      expectedVersion: project.version,
      tabId,
      paneId,
      name: agent.tabName ?? nextWorkspaceTabName(project.tabs),
      profile: "chat",
    });
    const pane = workspace.projects
      .find((item) => item.id === project.id)
      ?.tabs.find((tab) => tab.id === tabId)
      ?.nodes.find((node) => node.id === paneId);
    if (pane?.kind === "pane") {
      pane.sessionId = agent.id;
      if (agent.paneName) pane.name = agent.paneName;
    }
    snapshot();
  };
  const requestAgent = (operation: AgentOperation): Conversation => {
    if (operation.kind === "start") {
      const { project, tab, pane } = findPane(
        operation.projectId,
        operation.tabId,
        operation.paneId,
      );
      const prior = pane.sessionId ? conversations.get(pane.sessionId) : undefined;
      if (prior) return prior;
      if (project.version !== operation.expectedVersion || workspace.epoch !== operation.epoch)
        throw new Error("Workspace changed. Retry with its current version.");
      const id = newRequestId(),
        now = new Date().toISOString();
      const conversation: Conversation = {
        agent: AgentInfoSchema.parse({
          ...demoAgent,
          id,
          projectId: project.id,
          name: tab.name,
          directory: project.directory,
          threadId: "demo-thread-" + id,
          turnId: null,
          status: "idle",
          pending: [],
          attention: null,
          revision: 1,
          startedAt: now,
          updatedAt: now,
          turnStartedAt: null,
        }),
        items: [],
      };
      conversations.set(id, conversation);
      pane.sessionId = id;
      project.version++;
      workspace.revision++;
      snapshot();
      state(conversation);
      return conversation;
    }
    const conversation = conversations.get(operation.sessionId);
    if (!conversation) throw new Error("Agent not found");
    if (operation.kind === "pin") {
      // As the daemon does: pinning is not activity, so the chat keeps its place.
      conversation.agent = {
        ...conversation.agent,
        pinned: operation.pinned || undefined,
        revision: conversation.agent.revision + 1,
      };
      broadcast({ type: "agent.state", agent: conversation.agent });
    }
    if (operation.kind === "delete") {
      clearInterval(conversation.timer);
      conversations.delete(conversation.agent.id);
      broadcast({
        type: "agent.list",
        agents: [...conversations.values()].map((entry) => entry.agent),
      });
      return { agent: conversation.agent, items: [] };
    }
    if (operation.kind === "open-session") showInTab(conversation.agent);
    if (operation.kind === "fork-session") {
      if (operation.expectedRevision !== conversation.agent.revision)
        throw new Error("Agent changed. Try again.");
      const id = newRequestId(),
        now = new Date().toISOString();
      const fork: Conversation = {
        agent: {
          ...conversation.agent,
          id,
          name: `${conversation.agent.name.slice(0, 70)} (fork)`,
          tabName: undefined,
          paneName: undefined,
          pinned: undefined,
          threadId: "demo-thread-" + id,
          turnId: null,
          status: "idle",
          pending: [],
          attention: null,
          revision: 1,
          startedAt: now,
          updatedAt: now,
          turnStartedAt: null,
        },
        items: conversation.items.map((item) => ({ ...item, id: newRequestId(), sessionId: id })),
      };
      conversations.set(id, fork);
      showInTab(fork.agent);
      state(fork);
      return fork;
    }
    if (operation.kind === "respond") {
      if (!conversation.agent.pending.some((pending) => pending.id === operation.pendingId))
        throw new Error("Request is no longer pending");
      conversation.agent = {
        ...conversation.agent,
        pending: [],
        status: "done",
        attention: null,
        turnStartedAt: null,
      };
      state(conversation);
    }
    if (operation.kind === "interrupt") {
      for (const item of conversation.items)
        if (item.status === "running") {
          item.status = "interrupted";
          item.revision++;
          broadcast({ type: "agent.item", item });
        }
      complete(conversation);
    }
    if (operation.kind === "seen" && conversation.agent.attention?.id === operation.attentionId) {
      conversation.agent = {
        ...conversation.agent,
        attention: { ...conversation.agent.attention, seen: true },
      };
      state(conversation);
    }
    if (operation.kind === "configure") {
      if (operation.expectedRevision !== conversation.agent.revision)
        throw new Error("Agent settings changed. Retry.");
      conversation.agent = { ...conversation.agent, settings: operation.settings };
      state(conversation);
    }
    if (operation.kind === "send") {
      if (["working", "needs_input", "starting"].includes(conversation.agent.status))
        throw new Error("Agent is busy; queue a follow-up.");
      const turnId = newRequestId();
      const user: AgentItem = {
        id: newRequestId(),
        sessionId: conversation.agent.id,
        turnId,
        position: conversation.items.length,
        revision: 0,
        kind: "user",
        title: "You",
        text:
          operation.text +
          (operation.attachments?.length
            ? "\n\nAttached: " + operation.attachments.map((file) => file.name).join(", ")
            : ""),
        detail: "",
        status: "completed",
        createdAt: new Date().toISOString(),
      };
      conversation.items.push(user);
      broadcast({ type: "agent.item", item: user });
      if (/ask (me )?a question/i.test(operation.text)) {
        const pendingId = newRequestId();
        conversation.agent = {
          ...conversation.agent,
          status: "needs_input",
          turnId,
          pending: [
            {
              id: pendingId,
              turnId,
              kind: "questions",
              title: "Choose a test target",
              summary: "This is a simulated agent question.",
              detail: "",
              decisions: [],
              questions: [
                {
                  id: "platform",
                  header: "Platform",
                  question: "Which platform should I verify?",
                  isSecret: false,
                  options: [
                    { label: "iOS", description: "Verify iPhone" },
                    { label: "Android", description: "Verify Android" },
                  ],
                },
              ],
            },
          ],
          attention: {
            id: pendingId,
            kind: "needs_input",
            createdAt: new Date().toISOString(),
            seen: false,
          },
        };
        state(conversation);
        return conversation;
      }
      const reply: AgentItem = {
        ...user,
        id: newRequestId(),
        position: conversation.items.length,
        kind: "assistant",
        title: "Codex",
        text: "",
        status: "running",
      };
      conversation.items.push(reply);
      conversation.agent = {
        ...conversation.agent,
        status: "working",
        turnId,
        pending: [],
        attention: null,
        turnStartedAt: new Date().toISOString(),
      };
      state(conversation);
      const text =
        "This is a simulated response. Your message traveled through the shared Concors protocol. Connect a real machine to run coding agents and see their actual output here.";
      let offset = 0;
      conversation.timer = setInterval(() => {
        offset += 16;
        reply.text = text.slice(0, offset);
        reply.revision++;
        reply.status = offset >= text.length ? "completed" : "running";
        broadcast({ type: "agent.item", item: { ...reply } });
        if (reply.status === "completed") complete(conversation);
      }, 110);
    }
    return conversation;
  };
  class DemoSocket implements WebSocketLike {
    readyState = 0;
    private listeners = new Map<
      string,
      ((event: { data: unknown; code: number; reason: string }) => void)[]
    >();
    private viewer = newRequestId();
    private attached = new Set<string>();
    constructor() {
      sockets.add(this);
      queueMicrotask(() => {
        if (this.readyState !== 3) {
          this.readyState = 1;
          this.dispatch("open");
        }
      });
    }
    addEventListener(
      type: string,
      listener: (event: { data: unknown; code: number; reason: string }) => void,
    ) {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    private dispatch(type: string, data?: unknown) {
      for (const listener of this.listeners.get(type) ?? [])
        listener({ data, code: 1000, reason: "Demo disconnected" });
    }
    emit(message: DaemonMessage) {
      if (this.readyState === 1) this.dispatch("message", JSON.stringify(message));
    }
    close() {
      this.readyState = 3;
      sockets.delete(this);
      for (const terminal of terminals.values())
        if (terminal.owner === this.viewer) terminal.owner = null;
      this.dispatch("close");
    }
    send(raw: string) {
      const parsed = parseClientMessage(raw);
      if (!parsed.success || this.readyState !== 1) return;
      const message = parsed.data;
      queueMicrotask(() => {
        if (this.readyState !== 1) return;
        const key =
          "requestId" in message
            ? message.requestId
            : "commandId" in message
              ? message.commandId
              : null;
        const cached = key ? replies.get(key) : undefined;
        if (cached) {
          this.emit(cached);
          return;
        }
        const reply = (result: DaemonMessage) => {
          if (key) {
            replies.set(key, result);
            if (replies.size > 256) replies.delete(replies.keys().next().value ?? "");
          }
          this.emit(result);
        };
        try {
          switch (message.type) {
            case "client.hello":
              this.emit({
                type: "daemon.ready",
                protocolVersion: "v1",
                daemonVersion: "0.1.0",
                status: "ready",
                capabilities: [
                  "machine-resources",
                  "workspace",
                  "terminal",
                  "agents",
                  "agent-chat",
                  "agent-composer",
                  "agent-attention",
                  "terminal-recovery",
                  "directional-pane-split",
                  "pane-rename",
                  "project-rename",
                  "workspace-pane-rearrangement",
                  "folder-workspaces",
                  AGENT_PIN_DELETE_CAPABILITY,
                  AGENT_USAGE_CAPABILITY,
                  DICTATION_CAPABILITY,
                  PULL_REQUESTS_CAPABILITY,
                  PULL_REQUEST_ACTIONS_CAPABILITY,
                  PULL_REQUEST_STATES_CAPABILITY,
                  SCHEDULES_CAPABILITY,
                  ...(changes ? [SESSION_CHANGES_CAPABILITY] : []),
                ],
              });
              this.emit({ type: "schedule.list", schedules });
              break;
            case "pull-request.request":
              reply({
                type: "pull-request.result",
                requestId: message.requestId,
                outcome: demoPullRequests(message.operation, workspace),
              });
              break;
            case "changes.request": {
              const outcome = changes?.handle(message.operation) ?? {
                status: "error" as const,
                message: "The demo has no changes to review.",
              };
              reply({ type: "changes.result", requestId: message.requestId, outcome });
              const chat = conversations.get(message.operation.sessionId);
              if (changes && chat && message.operation.kind !== "list") {
                chat.agent.changes = changes.summary();
                state(chat);
              }
              break;
            }
            case "provider.request":
              reply({
                type: "provider.result",
                requestId: message.requestId,
                outcome:
                  message.operation.kind === "list"
                    ? {
                        status: "ok",
                        revision: 0,
                        providers: (
                          [
                            ["codex", "Codex"],
                            ["claude", "Claude Code"],
                            ["opencode", "OpenCode"],
                          ] as const
                        ).map(([engine, label]) => ({
                          id: engine,
                          engine,
                          label,
                          command: [engine],
                          enabled: true,
                          envKeys: [],
                          installed: true,
                          customized: false,
                          canInstall: false,
                          installStatus: "idle",
                        })),
                      }
                    : {
                        status: "error",
                        message: "Provider settings are not simulated in this demo.",
                      },
              });
              break;
            case "schedule.request": {
              const result = applyDemoSchedule(schedules, message.operation);
              if (typeof result !== "string") schedules = result;
              reply({
                type: "schedule.result",
                requestId: message.requestId,
                outcome: demoScheduleOutcome(result),
              });
              if (typeof result !== "string") broadcast({ type: "schedule.list", schedules });
              break;
            }
            case "dictation.request":
              // Nothing is transcribed here: the demo has no machine to hear the words.
              if (message.operation.kind === "finish")
                this.emit({
                  type: "dictation.transcript",
                  dictationId: message.operation.dictationId,
                  text: DEMO_DICTATION,
                  final: true,
                });
              reply({
                type: "dictation.result",
                requestId: message.requestId,
                outcome: { status: "ok", model: { state: "ready" } },
              });
              break;
            case "dictation.audio":
              this.emit({
                type: "dictation.transcript",
                dictationId: message.dictationId,
                text: DEMO_DICTATION,
                final: false,
              });
              break;
            case "workspace.subscribe":
              this.emit({ type: "workspace.snapshot", snapshot: workspace });
              if (tree) failSoon(tree.failing);
              this.emit({
                type: "agent.list",
                agents: [...conversations.values()].map((entry) => entry.agent),
              });
              this.emit({ type: "project.setups", setups: [...setups.values()] });
              for (const terminal of terminals.values())
                this.emit({ type: "terminal.state", session: terminal.session });
              break;
            case "resource.request":
              reply(resources(message));
              break;
            case "workspace.command":
              if (message.epoch !== workspace.epoch)
                throw new Error("Workspace was reset. Refresh before retrying.");
              workspace = applyWorkspaceOperation(workspace, message.operation);
              snapshot();
              reply({
                type: "workspace.result",
                commandId: message.commandId,
                outcome: { status: "accepted", revision: workspace.revision },
              });
              break;
            case "agent.request": {
              const conversation = requestAgent(message.operation);
              const before =
                message.operation.kind === "read" ? message.operation.before : undefined;
              const after = message.operation.kind === "read" ? message.operation.after : undefined;
              const matching = conversation.items.filter(
                (item) =>
                  (before === undefined || item.position < before) &&
                  (after === undefined || item.position > after),
              );
              const items = after === undefined ? matching.slice(-80) : matching.slice(0, 80);
              reply({
                type: "agent.result",
                requestId: message.requestId,
                outcome: {
                  status: "ok",
                  conversation: {
                    agent: conversation.agent,
                    items,
                    hasMore: conversation.items.some(
                      (item) => item.position < (items[0]?.position ?? 0),
                    ),
                    hasNewer: conversation.items.some(
                      (item) => item.position > (items.at(-1)?.position ?? Infinity),
                    ),
                  },
                  ...(message.operation.kind === "usage" ? { usage: demoPlanUsage() } : {}),
                },
              });
              break;
            }
            case "terminal.request": {
              const op = message.operation;
              if (op.kind === "list") {
                reply({
                  type: "terminal.result",
                  requestId: message.requestId,
                  outcome: {
                    status: "ok",
                    sessions: [...terminals.values()].map((terminal) => terminal.session),
                  },
                });
                break;
              }
              let terminal: TerminalState | undefined;
              if (op.kind === "start") {
                const { project, pane } = findPane(op.projectId, op.tabId, op.paneId);
                terminal = pane.sessionId ? terminals.get(pane.sessionId) : undefined;
                if (!terminal || terminal.session.status !== "running") {
                  if (
                    workspace.epoch !== op.epoch ||
                    project.version !== op.expectedVersion ||
                    pane.profile === "chat"
                  )
                    throw new Error("Pane changed. Refresh and retry.");
                  const id = newRequestId();
                  terminal = {
                    session: {
                      ...demoTerminal,
                      id,
                      projectId: project.id,
                      directory: project.directory,
                      profile: pane.profile,
                      cols: op.cols,
                      rows: op.rows,
                      startedAt: new Date().toISOString(),
                    },
                    sequence: 0,
                    output: "Concors demo. Commands are simulated.\r\n$ ",
                    owner: null,
                  };
                  terminals.set(id, terminal);
                  pane.sessionId = id;
                  project.version++;
                  workspace.revision++;
                  snapshot();
                }
              } else terminal = terminals.get(op.sessionId);
              if (!terminal) throw new Error("Terminal not found");
              const id = terminal.session.id;
              if (op.kind === "attach") {
                this.attached.add(id);
                this.emit({
                  type: "terminal.snapshot",
                  session: terminal.session,
                  sequence: terminal.sequence,
                  data: terminal.output,
                  ownerId: terminal.owner,
                  viewerId: this.viewer,
                });
              }
              if (op.kind === "claim" || op.kind === "resize") {
                if (op.kind === "claim" && (!op.ifUnowned || terminal.owner === null))
                  terminal.owner = this.viewer;
                if (terminal.owner === this.viewer)
                  terminal.session = { ...terminal.session, cols: op.cols, rows: op.rows };
                broadcast({
                  type: "terminal.owner",
                  sessionId: id,
                  ownerId: terminal.owner,
                  cols: terminal.session.cols,
                  rows: terminal.session.rows,
                });
              }
              if (op.kind === "detach") {
                this.attached.delete(id);
                if (terminal.owner === this.viewer) terminal.owner = null;
              }
              if (op.kind === "stop") {
                terminal.session = { ...terminal.session, status: "exited", exitCode: 0 };
                broadcast({ type: "terminal.state", session: terminal.session });
              }
              reply({
                type: "terminal.result",
                requestId: message.requestId,
                outcome: { status: "ok", sessions: [terminal.session] },
              });
              break;
            }
            case "terminal.input": {
              const terminal = terminals.get(message.sessionId);
              if (
                !terminal ||
                terminal.owner !== this.viewer ||
                terminal.session.status !== "running" ||
                !this.attached.has(message.sessionId)
              )
                return;
              const data = message.data.replace(
                /\r/g,
                "\r\n[demo: command received]\r\n~/concors $ ",
              );
              terminal.output = (terminal.output + data).slice(-32000);
              broadcast({
                type: "terminal.output",
                sessionId: terminal.session.id,
                sequence: ++terminal.sequence,
                data,
              });
              break;
            }
            case "project.request": {
              const op = message.operation;
              if (op.kind === "browse") {
                if (op.epoch !== workspace.epoch) throw new Error("Workspace was reset");
                const directory =
                  (op.directory || "~").replace(/^~/, "/home/demo").replace(/\/$/, "") || "/";
                reply({
                  type: "project.result",
                  requestId: message.requestId,
                  outcome: {
                    status: "listed",
                    directory,
                    parent:
                      directory === "/"
                        ? null
                        : directory.slice(0, directory.lastIndexOf("/")) || "/",
                    home: "/home/demo",
                    entries:
                      directory === "/home/demo"
                        ? [{ name: "concors", directory: "/home/demo/concors" }]
                        : [],
                    truncated: false,
                  },
                });
                break;
              }
              if (op.kind === "cancel") {
                const setup = setups.get(op.id);
                if (setup) setup.status = "cancelled";
              } else {
                if (op.epoch !== workspace.epoch) throw new Error("Workspace was reset");
                const setup: ProjectSetup = {
                  id: op.id,
                  name:
                    op.kind === "workspace"
                      ? "New workspace"
                      : op.directory.split("/").filter(Boolean).at(-1) || "Workspace",
                  directory:
                    op.kind === "workspace" ? `/home/demo/workspaces/${op.id}` : op.directory,
                  repository: op.kind === "workspace" ? "" : op.repository,
                  mode: op.kind === "workspace" ? "create" : op.mode,
                  status: "working",
                  progress: "Simulating project setup. No files are created.",
                };
                setups.set(op.id, setup);
                setTimeout(() => {
                  if (setup.status !== "working") return;
                  try {
                    workspace = applyWorkspaceOperation(workspace, {
                      kind: "project.add",
                      projectId: op.id,
                      name: setup.name,
                      directory: setup.directory,
                    });
                    setup.status = "done";
                    setup.progress = "Demo project ready. No real files were changed.";
                    snapshot();
                  } catch (cause) {
                    setup.status = "failed";
                    setup.progress = cause instanceof Error ? cause.message : "Setup failed";
                  }
                  broadcast({ type: "project.setups", setups: [...setups.values()] });
                }, 300);
              }
              broadcast({ type: "project.setups", setups: [...setups.values()] });
              reply({
                type: "project.result",
                requestId: message.requestId,
                outcome: { status: "ok" },
              });
              break;
            }
          }
        } catch (cause) {
          const text = cause instanceof Error ? cause.message : "Demo request failed";
          if (message.type === "workspace.command")
            reply({
              type: "workspace.result",
              commandId: message.commandId,
              outcome: {
                status: "rejected",
                code: cause instanceof WorkspaceOperationError ? cause.code : "INVALID_OPERATION",
                message: text,
              },
            });
          else if (message.type === "agent.request")
            reply({
              type: "agent.result",
              requestId: message.requestId,
              outcome: { status: "error", message: text },
            });
          else if (message.type === "terminal.request")
            reply({
              type: "terminal.result",
              requestId: message.requestId,
              outcome: { status: "error", message: text },
            });
          else if (message.type === "project.request")
            reply({
              type: "project.result",
              requestId: message.requestId,
              outcome: { status: "error", message: text },
            });
        }
      });
    }
  }
  const response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  return {
    socket: () => new DemoSocket(),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      );
      const path = url.pathname,
        method = init?.method ?? "GET";
      const raw: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const dm = channelDemo?.(path, method, body) ?? messages?.(path, method, body);
      if (dm)
        return dm.status === 204
          ? new Response(null, { status: 204 })
          : response(dm.body, dm.status);
      // Opt-in: a teammate's machine shared with the demo person, for "Shared with you".
      if (path === "/api/v1/shares")
        return response({ machines: sharedWithMe ? [demoSharedMachine] : [] });
      if (path === "/api/v1/me")
        return response(
          messages
            ? { ...demoMe, session: { ...demoMe.session, activeOrganizationId: demoTeam.id } }
            : demoMe,
        );
      if (path === "/api/v1/github/")
        return response({
          configured: false,
          connected: false,
          login: null,
          updatedAt: null,
          manageUrl: null,
        });
      if (path === "/api/v1/organizations")
        return response({
          organizations: [
            {
              id: "demo-org",
              name: "Personal workspace",
              slug: "demo",
              logo: null,
              isPersonal: true,
              role: "owner",
              createdAt: demoMe.user.createdAt,
            },
            ...(messages ? [demoTeam] : []),
          ],
        });
      if (path === "/api/v1/mobile/capabilities")
        return response({
          version: 1,
          remoteAccess: true,
          pushNotifications: false,
          accountDeletion: false,
        });
      if (path === "/api/auth/sign-out" || path === "/api/auth/organization/set-active")
        return response({});
      if (path === "/api/v1/machines/catalog")
        return response({
          regions: [{ id: "US-EAST-VA", location: "Virginia (demo)", countryCode: "US" }],
          sizes: [
            {
              id: "medium",
              label: "Medium",
              vcpus: 4,
              ramGb: 8,
              diskGb: 80,
              monthlyPrice: null,
            },
          ],
          image: "Ubuntu (simulated)",
          sshUser: "ubuntu",
        });
      if (path === "/api/v1/machines") {
        if (method === "POST") {
          const machine = {
            ...demoMachine,
            id: newRequestId(),
            name: String(body.name),
            region: String(body.region),
            size: String(body.size),
            status: "provisioning" as const,
            statusMessage:
              "Simulated provisioning. Use the original demo machine for workspace testing.",
          };
          machines.push(machine);
          return response({ machine });
        }
        return response({
          machines: machines.map((machine) => ({
            ...machine,
            agentSeenAt: new Date().toISOString(),
          })),
        });
      }
      const machineId = path.match(/^\/api\/v1\/machines\/([^/]+)(\/resume|\/icon)?$/);
      if (machineId) {
        const machine = machines.find((item) => item.id === machineId[1]);
        if (!machine) return response({ message: "Demo machine not found" }, 404);
        if (method === "DELETE") {
          machine.cancelledAt = new Date().toISOString();
          machine.paidUntil = "2099-01-01T00:00:00.000Z";
        }
        if (machineId[2] === "/resume") machine.cancelledAt = null;
        if (method === "PATCH") {
          if (machineId[2] === "/icon") machine.icon = MachineIconSchema.parse(body.icon);
          else machine.name = String(body.name);
        }
        return response({ machine });
      }
      if (path === "/api/v1/billing")
        return response({
          configured: false,
          hasPaymentMethod: false,
          card: null,
          paymentFailedAt: null,
          prices: [],
        });
      if (path === "/api/v1/billing/invoices") return response({ invoices: [] });
      if (path === "/api/v1/ssh-keys") {
        if (method === "POST") {
          const sshKey: SshKey = {
            id: newRequestId(),
            organizationId: "demo-org",
            createdByUserId: "demo-user",
            name: String(body.name),
            type: "ssh-ed25519",
            publicKey: String(body.publicKey),
            fingerprint: "SHA256:simulated-key",
            createdAt: new Date().toISOString(),
          };
          keys.push(sshKey);
          return response({ sshKey });
        }
        return response({ sshKeys: keys });
      }
      if (method === "DELETE" && path.startsWith("/api/v1/ssh-keys/")) {
        keys = keys.filter((key) => key.id !== path.split("/").at(-1));
        return response({});
      }
      return response({ message: "Not available in demo mode" }, 404);
    }) as typeof fetch,
  };
}
