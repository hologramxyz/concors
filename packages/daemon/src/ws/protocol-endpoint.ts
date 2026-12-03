import { providerExplainer, type ExplainModel } from "../supervisor/explain.ts";
import { SupervisorManager } from "../supervisor/manager.ts";
import { SupervisorTools } from "../supervisor/tools.ts";
import { BOTS_CAPABILITY, SUPERVISOR_CAPABILITY } from "@concors/protocol";
import { BotManager } from "../bots/manager.ts";
import { ScheduleManager } from "../schedules/manager.ts";
import { ScheduleStore } from "../schedules/store.ts";
import { ScheduleTools } from "../schedules/tools.ts";
import { TriggerManager } from "../triggers/manager.ts";
import { TriggerStore } from "../triggers/store.ts";
import { registerTriggerHttp } from "../triggers/http.ts";
import { WEBHOOK_TRIGGERS_CAPABILITY } from "@concors/protocol";
import {
  ATTACHMENT_UPLOADS_CAPABILITY,
  DICTATION_CAPABILITY,
  HEARTBEAT_INTERVAL_MS,
  SCHEDULES_CAPABILITY,
} from "@concors/protocol";
import { Uploads } from "../agents/uploads.ts";
import { forLegacyClients } from "../agents/legacy-attachments.ts";
import { DictationService } from "../dictation/service.ts";
import { ThemeRegistry } from "../themes/registry.ts";
import { dirname, join, basename, isAbsolute, relative, sep } from "node:path";
import { ProviderRegistry } from "../agents/providers/registry.ts";
import { providerFactory } from "../agents/providers/index.ts";
import type { AccountBackendFactory } from "../agents/accounts/manager.ts";
import { ProjectFiles } from "../files/service.ts";
import { PageEditing } from "../files/editing.ts";
import { ArtifactOrigins } from "../files/origins.ts";
import { realpath } from "node:fs/promises";
import { AgentManager, type AgentProviderFactory } from "../agents/manager.ts";
import { AgentPlugins } from "../agents/plugins.ts";
import { SessionChangesService } from "../changes/service.ts";
import { ProjectManager } from "../projects/manager.ts";
import { WorkspacePullRequests, type GitHubSource } from "../projects/pull-requests.ts";
import { GitHubCredentials } from "../github/credentials.ts";
import { randomUUID } from "node:crypto";
import { TerminalManager } from "../terminal/manager.ts";
import {
  PROTOCOL_VERSIONS,
  WS_PATH,
  createProtocolError,
  parseClientMessage,
  type ClientMessage,
  type TerminalEvent,
  type DaemonMessage,
  type FileRequest,
  type PageEditor,
  type ProtocolError,
  isPagePath,
} from "@concors/protocol";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import type { WebSocket } from "ws";

import type { WorkspaceStore } from "../workspace/store.ts";

import type { DaemonState } from "../state.ts";
import { createHostUsageMonitor } from "../host/usage.ts";
import { MachineResources } from "../host/resources.ts";
import { PREVIEW_ACCESS_PATH } from "../hosting/preview-proxy.ts";
import { decodeIdentity, IDENTITY_HEADER, LOCAL_OWNER, type Identity } from "../access/identity.ts";
import { authorize, canOpenPreview, filterOutgoing, type AccessWorld } from "../access/policy.ts";
import { denial } from "../access/denial.ts";
import { People } from "../access/people.ts";
import { Desks } from "../access/desks.ts";
import { TEAM_ACCESS_CAPABILITY } from "@concors/protocol";

export interface ProtocolEndpointOptions {
  readonly agentProviderFactory?: AgentProviderFactory;
  /**
   * Writes the explanations of waiting items. The providers' own small models by default; tests
   * that inject providers get none unless they pass one.
   */
  readonly explainModel?: ExplainModel;
  readonly accountBackendFactory?: AccountBackendFactory;
  readonly gitHub?: GitHubSource;
  readonly speechModelsDirectory?: string;
  readonly claudeHome?: string;
  readonly state: DaemonState;
  readonly workspace: WorkspaceStore;
  /** How long a freshly-opened socket may stay silent before we drop it. */
  readonly handshakeTimeoutMs?: number;
  /**
   * Whether to read who a connection is from the identity header (see access/identity.ts). Only
   * when every request must carry the session host's private credential, which only the gateway
   * and this machine's app hold; otherwise every connection is the machine's owner.
   */
  readonly trustIdentityHeader?: boolean;
}

/** WebSocket close codes used by the daemon. 1002 = protocol error, 1001 = going away. */
const CLOSE_PROTOCOL_ERROR = 1002;
const CLOSE_GOING_AWAY = 1001;
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 5_000;
/** A client this far behind is dropped at once, so none can make the daemon hold more for it. */
const SEND_BUFFER_LIMIT = 64 * 1024 * 1024;
/** Behind by more than this, a client must keep draining its backlog or be dropped. */
const SEND_BACKLOG = 2 * 1024 * 1024;
const SEND_STALL_MS = 15_000;

/**
 * Mounts the Concors protocol WebSocket endpoint.
 *
 * Every connection goes through the handshake defined in `@concors/protocol`:
 *
 *   client.hello  →  validate  →  daemon.ready | error (+ close)
 *
 * Workspace subscriptions receive ordered authoritative snapshots. Returns a function that
 * closes every open connection during graceful shutdown.
 */
export function registerProtocolEndpoint(
  app: FastifyInstance,
  options: ProtocolEndpointOptions,
): () => Promise<void> {
  const handshakeTimeoutMs = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
  const connections = new Set<WebSocket>();
  const subscribers = new Set<WebSocket>();
  const agentV2 = new WeakSet<WebSocket>();
  const supervisorClients = new WeakSet<WebSocket>();
  const supervisorSessions = new Set(
    options.workspace
      .agents()
      .filter((a) => a.supervisor)
      .map((a) => a.id),
  );
  const scheduleClients = new WeakSet<WebSocket>();
  const triggerClients = new WeakSet<WebSocket>();
  const botClients = new WeakSet<WebSocket>();
  const dictationClients = new Set<WebSocket>();
  /** Clients that read attachment lists past the old bounds; the rest get them shortened. */
  const uploadClients = new WeakSet<WebSocket>();
  const hostUsage = createHostUsageMonitor();
  /** Who is on each connection; set before its first message is read. */
  const identities = new WeakMap<WebSocket, Identity>();
  const teamClients = new WeakSet<WebSocket>();
  const people = new People();
  const desks = new Desks(
    basename(options.workspace.attachmentsDirectory) === "attachments"
      ? join(dirname(options.workspace.attachmentsDirectory), "desks.json")
      : null,
  );
  /** A teammate's new tab is theirs to arrange (access/desks.ts). */
  const claimTab = (identity: Identity, tabId: string) => {
    if (identity.owner) return;
    const live = new Set(
      options.workspace.snapshot().projects.flatMap((project) => project.tabs.map((tab) => tab.id)),
    );
    if (live.has(tabId)) desks.claim(tabId, identity.person.id, live);
  };
  const world: AccessWorld = {
    snapshot: () => options.workspace.snapshot(),
    agent: (sessionId) => {
      try {
        return options.workspace.agent(sessionId);
      } catch {
        return undefined;
      }
    },
    terminalProject: (sessionId) =>
      options.workspace.terminals().find((terminal) => terminal.id === sessionId)?.projectId,
    tabOwner: (tabId) => desks.owner(tabId),
  };
  const identityOf = (socket: WebSocket): Identity => identities.get(socket) ?? LOCAL_OWNER;
  const send = (socket: WebSocket, original: DaemonMessage): void => {
    if (socket.readyState !== socket.OPEN) return;
    // Everything leaving the daemon passes the sharing filter for whoever is on this socket.
    const identity = identityOf(socket);
    const filtered = filterOutgoing(
      identity,
      original,
      world,
      people.selection(identity.person.id),
    );
    if (!filtered) return;
    let message = people.personalize(identity, filtered);
    if (!supervisorClients.has(socket)) {
      if (message.type === "agent.state" && message.agent.supervisor) return;
      if (message.type === "agent.item" && supervisorSessions.has(message.item.sessionId)) return;
      if (message.type === "agent.list")
        message = { ...message, agents: message.agents.filter((a) => !a.supervisor) };
      if (message.type === "workspace.snapshot" && message.snapshot.supervisor) {
        const { supervisor: _supervisor, ...snapshot } = message.snapshot;
        message = { ...message, snapshot };
      }
    }
    if (!agentV2.has(socket) && (message.type === "agent.state" || message.type === "agent.item")) {
      socket.send(
        JSON.stringify({
          type: "error",
          error: createProtocolError(
            "PROTOCOL_VERSION_UNSUPPORTED",
            "Update Concors on this device to use unified agent chat with this daemon.",
          ),
        }),
      );
      socket.close(CLOSE_PROTOCOL_ERROR, "Agent client upgrade required");
      return;
    }
    if (socket.bufferedAmount > SEND_BUFFER_LIMIT) {
      socket.close(1013, "Client must reconnect to catch up");
      return;
    }
    socket.send(JSON.stringify(uploadClients.has(socket) ? message : forLegacyClients(message)));
    watchBacklog(socket);
  };
  /**
   * A full chat list can run to megabytes (each Claude chat lists its commands), so a backlog alone
   * is no sign of a stuck client. One that stops draining it is dropped, and reconnects to catch up.
   */
  const backlogs = new Map<WebSocket, ReturnType<typeof setTimeout>>();
  const watchBacklog = (socket: WebSocket) => {
    if (backlogs.has(socket) || socket.bufferedAmount <= SEND_BACKLOG) return;
    const queued = socket.bufferedAmount;
    const timer = setTimeout(() => {
      backlogs.delete(socket);
      if (socket.readyState !== socket.OPEN) return;
      if (socket.bufferedAmount >= queued) socket.close(1013, "Client must reconnect to catch up");
      else watchBacklog(socket);
    }, SEND_STALL_MS);
    timer.unref();
    backlogs.set(socket, timer);
  };

  const accessState = (identity: Identity): DaemonMessage => ({
    type: "access.state",
    you: identity.person,
    owner: identity.owner,
    grants: [...identity.grants],
    machineOwner: people.machineOwner(),
    present: people.present(),
    members: people.membersFor(identity),
  });
  /** Who is here changed: everyone connected hears it, in their own access.state. */
  const broadcastAccess = () => {
    for (const target of subscribers)
      if (teamClients.has(target)) send(target, accessState(identityOf(target)));
  };
  const dictation = options.speechModelsDirectory
    ? new DictationService(options.speechModelsDirectory)
    : undefined;
  dictation?.onModel((model) => {
    for (const target of dictationClients) send(target, { type: "dictation.model", model });
  });
  const files = new ProjectFiles(options.workspace);
  const resources = new MachineResources(options.workspace);
  const pullRequests = options.gitHub
    ? new WorkspacePullRequests(
        options.workspace,
        new GitHubCredentials(options.gitHub.token),
        options.gitHub.fetch,
        options.gitHub.pullRequest,
      )
    : new WorkspacePullRequests(options.workspace);
  const projects = new ProjectManager(options.workspace, () => {
    for (const target of subscribers) {
      send(target, { type: "workspace.snapshot", snapshot: options.workspace.snapshot() });
      send(target, { type: "project.setups", setups: options.workspace.projectSetups() });
    }
  });
  const attachments = options.workspace.attachmentsDirectory;
  const uploads = new Uploads(attachments);
  // Pages being edited, and the chat that last wrote each file (docs/pages.md, docs/artifacts.md),
  // sent to everyone together as `file.activity`, each narrowed to what they may see.
  let activityTimer: ReturnType<typeof setTimeout> | undefined;
  const fileActivity = (): DaemonMessage => ({
    type: "file.activity",
    editing: pageEditing.list(),
    origins: origins.list(),
  });
  const broadcastFileActivity = () => {
    if (activityTimer) return;
    activityTimer = setTimeout(() => {
      activityTimer = undefined;
      const message = fileActivity();
      for (const target of subscribers) send(target, message);
    }, 50);
    activityTimer.unref();
  };
  const pageEditing = new PageEditing(broadcastFileActivity);
  const origins = new ArtifactOrigins(
    basename(attachments) === "attachments"
      ? join(dirname(attachments), "artifact-origins.json")
      : null,
  );
  const editorName = (editor: PageEditor) =>
    editor.person.name ||
    (editor.person.owner ? people.machineOwner()?.name : undefined) ||
    "Someone";
  const providers = new ProviderRegistry(
    basename(attachments) === "attachments"
      ? join(dirname(attachments), "providers")
      : attachments + "-providers",
    options.claudeHome,
  );
  const plugins = new AgentPlugins(providers);
  const themes = new ThemeRegistry(
    basename(attachments) === "attachments"
      ? join(dirname(attachments), "themes")
      : attachments + "-themes",
  );
  const terminals = new TerminalManager(
    options.workspace,
    () => {
      const snapshot = options.workspace.snapshot();
      for (const target of subscribers) send(target, { type: "workspace.snapshot", snapshot });
    },
    (session) => {
      for (const target of subscribers) send(target, { type: "terminal.state", session });
    },
    () => providers.terminalEnvironment(),
  );
  const scheduleTools = new ScheduleTools();
  const supervisorTools = new SupervisorTools();
  const agents = new AgentManager(
    options.workspace,
    (event) => {
      if (event.type === "agent.state") {
        schedules?.observe(event.agent);
        queueMicrotask(() => triggers?.observe(event.agent));
        if (event.agent.supervisor) supervisorSessions.add(event.agent.id);
      }
      // An exception here would be uncaught and end the daemon with every agent on the machine.
      queueMicrotask(() => {
        try {
          supervisor?.observe(event);
        } catch (error) {
          app.log.error({ err: error }, "Supervisor could not follow an agent event");
        }
        try {
          bots?.observe(event);
        } catch (error) {
          app.log.error({ err: error }, "Bots could not follow an agent event");
        }
      });
      for (const target of subscribers) send(target, event);
    },
    () => {
      for (const target of subscribers)
        send(target, { type: "workspace.snapshot", snapshot: options.workspace.snapshot() });
    },
    options.agentProviderFactory ?? providerFactory(providers),
    providers,
    options.accountBackendFactory,
    (info) => {
      if (info.supervisor) return supervisorTools.context(info);
      const bot = info.botId ? bots?.botById(info.botId) : undefined;
      if (!bot) return scheduleTools.context(info);
      // Answering a direct message: the control tool alone, within what the person who tagged
      // may see, and nothing of the harness's own (docs/direct-messages.md).
      if (info.dmThread)
        return {
          ...supervisorTools.context(info, bots?.instructions(bot, info.id)),
          lockdown: true,
        };
      // A bot has Supervisor's control tool within its scope, and the schedule tool, whose calls
      // the person still approves.
      const control = supervisorTools.context(info, bots?.instructions(bot));
      const schedule = scheduleTools.context(info);
      return {
        ...control,
        env: { ...schedule.env, ...control.env },
        instructions: [control.instructions, schedule.instructions].filter(Boolean).join("\n\n"),
        ...(schedule.mcp ? { extraMcp: [schedule.mcp] } : {}),
      };
    },
  );
  // A teammate below Admin sends turns that ask before reaching a secret file.
  agents.secretsAllowed = (person, info) => people.mayOpenSecrets(person.id, info);
  const sessionChanges = new SessionChangesService(
    options.workspace,
    agents.changes,
    new GitHubCredentials(options.gitHub?.token),
    options.gitHub?.createPullRequest,
  );
  const bots: BotManager | undefined = new BotManager(
    options.workspace,
    agents,
    providers,
    (list) => {
      for (const target of subscribers)
        if (botClients.has(target)) send(target, { type: "bot.list", bots: list });
    },
    basename(attachments) === "attachments"
      ? { dmDirectory: join(dirname(attachments), "direct-messages") }
      : {},
  );
  agents.bots = bots;
  agents.filesEdited = (sessionId, paths) =>
    void recordOrigins(sessionId, paths).catch(() => undefined);
  /** Paths as the tool named them, made relative to the chat's workspace folder. */
  const recordOrigins = async (sessionId: string, paths: readonly string[]) => {
    const agent = world.agent(sessionId);
    const project = agent
      ? options.workspace.snapshot().projects.find((item) => item.id === agent.projectId)
      : undefined;
    if (!agent || !project) return;
    const root = await realpath(project.directory).catch(() => project.directory);
    const inside = (
      await Promise.all(
        paths.map(async (path) => {
          const absolute = isAbsolute(path) ? path : join(agent.directory, path);
          const real = await realpath(absolute).catch(() => absolute);
          for (const base of [root, project.directory]) {
            const from = relative(base, real);
            if (from && !from.startsWith("..") && !isAbsolute(from))
              return from.split(sep).join("/");
          }
          return null;
        }),
      )
    ).filter((path): path is string => !!path);
    if (!inside.length) return;
    origins.record(sessionId, project.id, inside);
    broadcastFileActivity();
  };
  const schedules = new ScheduleManager(
    new ScheduleStore(
      basename(attachments) === "attachments"
        ? join(dirname(attachments), "schedules.sqlite")
        : ":memory:",
    ),
    options.workspace,
    agents,
    providers,
    (list) => {
      for (const target of subscribers)
        if (scheduleClients.has(target)) send(target, { type: "schedule.list", schedules: list });
    },
  );
  const triggers = new TriggerManager(
    new TriggerStore(
      basename(attachments) === "attachments"
        ? join(dirname(attachments), "triggers.sqlite")
        : ":memory:",
    ),
    options.workspace,
    agents,
    providers,
    (triggers) => {
      for (const target of subscribers)
        if (triggerClients.has(target)) send(target, { type: "trigger.list", triggers });
    },
  );
  agents.triggerLabel = (id) => triggers.label(id);
  bots.scheduleName = (runId) =>
    schedules.list().find((schedule) => schedule.runs.some((run) => run.id === runId))?.name;
  registerTriggerHttp(app, triggers);
  const workspaceChanged = () => {
    for (const target of subscribers)
      send(target, { type: "workspace.snapshot", snapshot: options.workspace.snapshot() });
  };
  const supervisor = new SupervisorManager(
    options.workspace,
    agents,
    providers,
    workspaceChanged,
    (command) => {
      const { result, changed } = options.workspace.execute(command, { preserveSelection: true });
      if (changed) {
        workspaceChanged();
        if (command.operation.kind === "project.close")
          terminals.stopProject(command.operation.projectId);
        agents.workspaceEdited();
      }
      return result;
    },
    options.explainModel ?? (options.agentProviderFactory ? null : providerExplainer),
  );
  supervisor.bots = bots;
  app.addHook("onReady", async () => {
    // Injected providers (tests) never run the real CLIs, so there are no versions to check.
    if (!options.agentProviderFactory)
      providers.startVersionChecks(
        (id, engine) => agents.usingProvider(id) || terminals.runningAgent(engine),
      );
    dictation?.start();
    uploads.start();
    await scheduleTools.start(schedules);
    if (supervisor) await supervisorTools.start(supervisor);
    schedules.start();
  });
  app.addHook("onClose", async () => {
    const closingSchedules = schedules.close();
    await triggers.close();
    await scheduleTools.close();
    supervisor?.close();
    await supervisorTools.close();
    providers.close();
    hostUsage.close();
    dictation?.close();
    await uploads.close();
    await agents.close();
    await closingSchedules;
    projects.close();
    terminals.close();
  });

  /** Claims a page for this person, or lets it go. Only pages of an open workspace. */
  const editPage = (
    requestId: string,
    operation: Extract<FileRequest["operation"], { kind: "editing" }>,
    identity: Identity,
    connection: string,
  ): DaemonMessage => {
    const result = (outcome: Extract<DaemonMessage, { type: "file.result" }>["outcome"]) =>
      ({ type: "file.result", requestId, outcome }) as const;
    const snapshot = options.workspace.snapshot();
    if (snapshot.epoch !== operation.epoch)
      return result({ status: "error", message: "Machine state changed. Reconnect first." });
    if (!snapshot.projects.some((project) => project.id === operation.projectId))
      return result({ status: "error", message: "Project is no longer available." });
    if (!isPagePath(operation.path) || operation.path.split(/[\\/]/).includes(".."))
      return result({ status: "error", message: "Only pages (Markdown and CSV) are edited here." });
    const page = {
      projectId: operation.projectId,
      path: operation.path,
      directory: operation.directory,
    };
    if (!operation.editing) {
      pageEditing.release(page, identity.person);
      return result({ status: "editing", editing: false });
    }
    const claimed = pageEditing.claim(page, identity.person, connection);
    return claimed.ok
      ? result({ status: "editing", editing: true })
      : result({
          status: "conflict",
          message: `${editorName(claimed.holder)} is editing this page.`,
        });
  };

  // The gateway asks before it opens a preview for anyone but the owner (hosting/gateway.ts):
  // the identity is the one it read from their token, and the answer follows their grants.
  app.get(PREVIEW_ACCESS_PATH, async (request, reply) => {
    const port = Number((request.query as { port?: unknown }).port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return reply.code(400).send();
    let identity: Identity = LOCAL_OWNER;
    const header = request.headers[IDENTITY_HEADER];
    if (options.trustIdentityHeader && header !== undefined) {
      try {
        identity = decodeIdentity(Array.isArray(header) ? (header[0] ?? "") : header);
      } catch {
        return reply.code(400).send();
      }
    }
    if (identity.owner) return { allow: true };
    const directory = await resources.processes.listenerDirectory(port).catch(() => null);
    return canOpenPreview(identity, directory ?? null, world)
      ? { allow: true }
      : reply.code(403).send({ allow: false });
  });

  app.get(WS_PATH, { websocket: true }, (socket, request) => {
    const origin = request.headers.origin;
    // Native/CLI clients do not send Origin. Browser clients must use a known local UI.
    if (
      origin &&
      ![
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
      ].includes(origin)
    ) {
      socket.close(1008, "Origin is not allowed");
      return;
    }
    const log = request.log.child({ connection: request.id });
    connections.add(socket);
    let unsubscribeUsage: (() => void) | undefined;
    const viewer = {
      id: randomUUID(),
      send: (event: TerminalEvent) => send(socket, event),
      active: () => socket.readyState === socket.OPEN,
    };
    // Heartbeats tell the client this socket still reaches the daemon, and pings tell the daemon
    // the client is still there: a connection that died without closing is noticed at both ends.
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let missedPongs = 0;
    socket.on("pong", () => {
      missedPongs = 0;
    });
    // Who this is was settled by the gateway that let the connection in; nothing the client
    // sends changes it.
    let identity: Identity = LOCAL_OWNER;
    const header = request.headers[IDENTITY_HEADER];
    if (options.trustIdentityHeader && header !== undefined) {
      try {
        identity = decodeIdentity(Array.isArray(header) ? (header[0] ?? "") : header);
      } catch {
        socket.close(1008, "Unreadable identity");
        return;
      }
    }
    identities.set(socket, identity);
    const actor = { person: identity.person, owner: identity.owner };
    socket.on("close", () => {
      if (people.leave(socket)) broadcastAccess();
      pageEditing.releaseConnection(viewer.id);
      clearInterval(heartbeat);
      clearTimeout(backlogs.get(socket));
      backlogs.delete(socket);
      unsubscribeUsage?.();
      connections.delete(socket);
      subscribers.delete(socket);
      dictationClients.delete(socket);
      dictation?.detach(viewer.id);
      uploads.detach(viewer.id);
      terminals.detach(viewer.id);
      void agents.accounts.detach(viewer.id);
    });

    new ConnectionHandler(socket, log, options.state, handshakeTimeoutMs, (message) => {
      if (message.type === "client.hello") {
        // Only after the handshake: a client still handshaking rejects messages it does not know.
        heartbeat ??= setInterval(() => {
          if (missedPongs >= 2) {
            log.info("closing a connection that stopped answering pings");
            socket.terminate();
            return;
          }
          missedPongs++;
          try {
            socket.ping();
          } catch {
            // The close handler cleans up a socket that is already gone.
          }
          send(socket, { type: "daemon.heartbeat" });
        }, HEARTBEAT_INTERVAL_MS);
        if (message.capabilities?.includes("agent-providers-v2")) agentV2.add(socket);
        if (message.capabilities?.includes(SUPERVISOR_CAPABILITY)) supervisorClients.add(socket);
        if (message.capabilities?.includes(SCHEDULES_CAPABILITY)) scheduleClients.add(socket);
        if (message.capabilities?.includes(WEBHOOK_TRIGGERS_CAPABILITY)) triggerClients.add(socket);
        if (message.capabilities?.includes(BOTS_CAPABILITY)) botClients.add(socket);
        if (dictation && message.capabilities?.includes(DICTATION_CAPABILITY))
          dictationClients.add(socket);
        if (message.capabilities?.includes(ATTACHMENT_UPLOADS_CAPABILITY))
          uploadClients.add(socket);
        if (message.capabilities?.includes(TEAM_ACCESS_CAPABILITY)) teamClients.add(socket);
        return;
      }
      // Every request is checked against who sent it before anything acts on it.
      const decision = authorize(identity, message, world);
      if (!decision.allow) {
        log.info(
          { person: identity.person.id, type: message.type, reason: decision.reason },
          "request denied",
        );
        const reply = denial(message, decision.reason, decision.notFound === true);
        if (reply) send(socket, reply);
        return;
      }
      if (decision.message) message = decision.message;
      if (
        message.type === "workspace.command" &&
        message.operation.kind === "selection.set" &&
        !identity.owner
      ) {
        // A teammate's selection is their own; the owner's devices keep sharing theirs.
        people.select(identity.person.id, {
          projectId: message.operation.projectId,
          tabId: message.operation.tabId,
        });
        const snapshot = options.workspace.snapshot();
        send(socket, { type: "workspace.snapshot", snapshot });
        send(socket, {
          type: "workspace.result",
          commandId: message.commandId,
          outcome: { status: "accepted", revision: snapshot.revision },
        });
        return;
      }
      if (
        message.type === "agent.request" &&
        message.operation.kind === "seen" &&
        !identity.owner
      ) {
        // So is what a teammate has seen: their unread marks never clear the owner's.
        people.seen(identity.person.id, message.operation.attentionId);
        const agent = world.agent(message.operation.sessionId);
        if (agent) send(socket, { type: "agent.state", agent });
        void agents
          .request(
            { ...message, operation: { kind: "read", sessionId: message.operation.sessionId } },
            viewer.id,
            actor,
          )
          .then((result) => send(socket, result));
        return;
      }
      if (message.type === "dictation.request" || message.type === "dictation.audio") {
        if (!dictation || !dictationClients.has(socket)) {
          if (message.type === "dictation.request")
            send(socket, {
              type: "error",
              error: createProtocolError("INVALID_MESSAGE", "Dictation is not available"),
            });
          return;
        }
        if (message.type === "dictation.audio") dictation.audio(viewer.id, message);
        else
          send(
            socket,
            dictation.request(viewer.id, message, (event) => send(socket, event)),
          );
        return;
      }
      if (
        message.type === "agent.request" &&
        (("origin" in message.operation && message.operation.origin) ||
          (!supervisorClients.has(socket) &&
            (("sessionId" in message.operation &&
              supervisorSessions.has(message.operation.sessionId)) ||
              ("projectId" in message.operation &&
                message.operation.projectId === options.workspace.snapshot().supervisor?.id))))
      ) {
        send(socket, {
          type: "agent.result",
          requestId: message.requestId,
          outcome: {
            status: "error",
            message: "Use the Supervisor conversation in an up-to-date Concors client.",
          },
        });
        return;
      }
      if (message.type === "agent.request" && !agentV2.has(socket)) {
        send(socket, {
          type: "agent.result",
          requestId: message.requestId,
          outcome: {
            status: "error",
            message: "Update Concors on this device to use unified agent chat with this daemon.",
          },
        });
        return;
      }
      if (message.type === "host.subscribe") {
        if (message.enabled) {
          unsubscribeUsage ??= hostUsage.subscribe((usage) =>
            send(socket, { type: "host.usage", usage }),
          );
        } else {
          unsubscribeUsage?.();
          unsubscribeUsage = undefined;
        }
        return;
      }
      if (
        message.type === "terminal.request" ||
        message.type === "terminal.input" ||
        message.type === "project.request" ||
        message.type === "agent.request" ||
        message.type === "file.request" ||
        message.type === "provider.request" ||
        message.type === "theme.request" ||
        message.type === "schedule.request" ||
        message.type === "trigger.request" ||
        message.type === "bot.request" ||
        message.type === "supervisor.request" ||
        message.type === "resource.request" ||
        message.type === "pull-request.request" ||
        message.type === "changes.request" ||
        message.type === "upload.request" ||
        message.type === "upload.chunk"
      ) {
        if (!subscribers.has(socket)) {
          send(socket, {
            type: "error",
            error: createProtocolError("INVALID_MESSAGE", "Subscribe to the workspace first"),
          });
          return;
        }
        if (message.type === "upload.chunk") uploads.chunk(viewer.id, message);
        else if (message.type === "upload.request")
          void uploads
            .request(viewer.id, message, (event) => send(socket, event))
            .then((result) => send(socket, result));
        else if (message.type === "supervisor.request") {
          if (supervisor && supervisorClients.has(socket)) {
            // An explanation can take a model call; everything else answers at once.
            if (message.operation.kind === "explain")
              void supervisor.explain(message, identity).then((result) => send(socket, result));
            else send(socket, supervisor.request(message, identity));
          } else
            send(socket, {
              type: "supervisor.result",
              requestId: message.requestId,
              outcome: { status: "error", message: "Update Concors to use Supervisor" },
            });
        } else if (message.type === "bot.request") {
          if (botClients.has(socket))
            void bots.request(message, identity).then((result) => send(socket, result));
          else
            send(socket, {
              type: "bot.result",
              requestId: message.requestId,
              outcome: { status: "error", message: "Update Concors to use bots" },
            });
        } else if (message.type === "trigger.request") send(socket, triggers.request(message));
        else if (message.type === "schedule.request") send(socket, schedules.request(message));
        else if (message.type === "resource.request")
          void resources.request(message).then((result) => send(socket, result));
        else if (message.type === "pull-request.request")
          void pullRequests.request(message).then((result) => send(socket, result));
        else if (message.type === "changes.request")
          void sessionChanges.request(message).then((result) => send(socket, result));
        else if (message.type === "theme.request")
          send(socket, {
            type: "theme.result",
            requestId: message.requestId,
            catalog: themes.catalog(),
          });
        else if (message.type === "provider.request") {
          if (message.operation.kind === "sessions-list")
            void agents.discoverSessions(message).then((result) => send(socket, result));
          else if (message.operation.kind === "recent-folders")
            void agents.recentFolders(message).then((result) => send(socket, result));
          else if (message.operation.kind === "account")
            void agents
              .providerAccount(viewer.id, message, actor)
              .then((result) => send(socket, result));
          else if (message.operation.kind === "usage")
            void agents.providerUsage(message).then((result) => send(socket, result));
          else if (
            message.operation.kind === "plugins" ||
            message.operation.kind === "plugin-enable"
          )
            void plugins.request(message).then((result) => send(socket, result));
          else if (message.operation.kind === "activate")
            send(socket, agents.activateSubscription(message));
          else {
            const result = providers.request(message);
            send(socket, result);
            if (message.operation.kind === "mcp-save" && result.outcome.status === "ok")
              agents.mcpServersChanged();
          }
        } else if (message.type === "file.request") {
          const operation = message.operation;
          const page = {
            projectId: operation.projectId,
            path: operation.path,
            directory: operation.directory,
          };
          // Someone else is editing this page: their draft wins until they finish.
          const holder =
            operation.kind === "write" || operation.kind === "editing"
              ? pageEditing.heldByOther(page, identity.person)
              : undefined;
          if (holder)
            send(socket, {
              type: "file.result",
              requestId: message.requestId,
              outcome: {
                status: "conflict",
                message:
                  operation.kind === "write"
                    ? `${editorName(holder)} is editing this page. Your draft is kept; save it when they finish.`
                    : `${editorName(holder)} is editing this page.`,
              },
            });
          else if (operation.kind === "editing")
            send(socket, editPage(message.requestId, operation, identity, viewer.id));
          else void files.request(message).then((result) => send(socket, result));
        } else if (message.type === "agent.request")
          void agents.request(message, viewer.id, actor).then((result) => send(socket, result));
        else if (message.type === "project.request") {
          if (message.operation.kind === "browse")
            void projects.browse(message).then((result) => send(socket, result));
          else send(socket, projects.request(message));
        } else if (message.type === "terminal.input")
          terminals.input(viewer, message.sessionId, message.data);
        else
          void terminals.request(viewer, message).then((result) => {
            if (
              message.operation.kind === "bind" &&
              message.operation.newTab &&
              result.outcome.status === "ok"
            )
              claimTab(identity, message.operation.tabId);
            send(socket, result);
          });
      } else if (message.type === "workspace.subscribe") {
        subscribers.add(socket);
        if (!identity.channel && people.join(socket, identity)) broadcastAccess();
        else if (teamClients.has(socket)) send(socket, accessState(identity));
        if (scheduleClients.has(socket))
          send(socket, { type: "schedule.list", schedules: schedules.list() });
        if (triggerClients.has(socket))
          send(socket, { type: "trigger.list", triggers: triggers.list() });
        if (botClients.has(socket)) send(socket, { type: "bot.list", bots: bots.list() });
        for (const session of options.workspace.terminals())
          send(socket, { type: "terminal.state", session });
        send(socket, { type: "agent.list", agents: [] });
        for (const agent of options.workspace.agents())
          send(socket, { type: "agent.state", agent });
        send(socket, { type: "project.setups", setups: options.workspace.projectSetups() });
        send(socket, { type: "workspace.snapshot", snapshot: options.workspace.snapshot() });
        send(socket, fileActivity());
      } else if (message.type === "workspace.command") {
        if (!subscribers.has(socket)) {
          send(socket, {
            type: "error",
            error: createProtocolError(
              "INVALID_MESSAGE",
              "Subscribe to the workspace before editing",
            ),
          });
          return;
        }
        try {
          const { result, snapshot, changed } = options.workspace.execute(message);
          if (changed && message.operation.kind === "tab.create")
            claimTab(identity, message.operation.tabId);
          if (changed && message.operation.kind === "pane.transfer" && message.operation.newTab)
            claimTab(identity, message.operation.targetTabId);
          // State is delivered before settlement, including fresh state after a conflict/retry.
          if (changed)
            for (const target of subscribers)
              send(target, { type: "workspace.snapshot", snapshot });
          else send(socket, { type: "workspace.snapshot", snapshot });
          send(socket, result);
          // Closing a workspace stops its terminals. Its chats stop as a closed tab's do: below,
          // once any reply under way has finished.
          if (changed && message.operation.kind === "project.close")
            terminals.stopProject(message.operation.projectId);
          // Renaming or closing a chat's pane: keep its names, stop a CLI left with nothing to show.
          if (changed) agents.workspaceEdited();
        } catch (error) {
          log.error({ err: error }, "workspace command failed");
          send(socket, {
            type: "workspace.result",
            commandId: message.commandId,
            outcome: {
              status: "rejected",
              code: "INTERNAL_ERROR",
              message: "Could not save workspace",
            },
          });
        }
      }
    }).run();
  });

  return async () => {
    pageEditing.close();
    origins.flush();
    providers.close();
    hostUsage.close();
    dictation?.close();
    await uploads.close();
    await agents.close();
    projects.close();
    terminals.close();
    for (const socket of connections) {
      socket.close(CLOSE_GOING_AWAY, "daemon shutting down");
    }
    connections.clear();
  };
}

class ConnectionHandler {
  #handshakeComplete = false;
  private readonly socket: WebSocket;
  private readonly log: FastifyBaseLogger;
  private readonly state: DaemonState;
  private readonly handshakeTimeoutMs: number;
  private readonly workspaceMessage: (message: ClientMessage) => void;

  constructor(
    socket: WebSocket,
    log: FastifyBaseLogger,
    state: DaemonState,
    handshakeTimeoutMs: number,
    workspaceMessage: (message: ClientMessage) => void,
  ) {
    this.socket = socket;
    this.log = log;
    this.state = state;
    this.handshakeTimeoutMs = handshakeTimeoutMs;
    this.workspaceMessage = workspaceMessage;
  }

  run(): void {
    const handshakeTimer = setTimeout(() => {
      if (!this.#handshakeComplete) {
        this.fail(
          createProtocolError(
            "HANDSHAKE_TIMEOUT",
            `No client.hello received within ${this.handshakeTimeoutMs}ms`,
          ),
        );
      }
    }, this.handshakeTimeoutMs);

    this.socket.on("message", (data) => {
      const decoded = decodeJson(data.toString());

      // Checked before schema validation so a newer/older client gets a precise error rather
      // than a generic validation failure.
      const unsupported = unsupportedProtocolVersion(decoded);
      if (unsupported !== null) {
        this.fail(
          createProtocolError(
            "PROTOCOL_VERSION_UNSUPPORTED",
            `Protocol version "${unsupported}" is not supported by this daemon`,
            { supported: PROTOCOL_VERSIONS },
          ),
        );
        return;
      }

      const parsed = parseClientMessage(decoded);
      if (!parsed.success) {
        const error = createProtocolError("INVALID_MESSAGE", "Message failed validation", {
          issues: parsed.error.issues,
        });
        if (this.#handshakeComplete) {
          this.send({ type: "error", error });
        } else {
          this.fail(error);
        }
        return;
      }
      this.handle(parsed.data);
    });

    this.socket.on("close", () => clearTimeout(handshakeTimer));
    this.socket.on("error", (err) => this.log.warn({ err }, "websocket error"));
  }

  private handle(message: ClientMessage): void {
    if (message.type !== "client.hello") {
      if (!this.#handshakeComplete)
        this.fail(createProtocolError("HANDSHAKE_REQUIRED", "Send client.hello first"));
      else this.workspaceMessage(message);
      return;
    }
    switch (message.type) {
      case "client.hello": {
        if (this.#handshakeComplete) {
          this.send({
            type: "error",
            error: createProtocolError("INVALID_MESSAGE", "Handshake already completed"),
          });
          return;
        }
        this.#handshakeComplete = true;
        this.log.info(
          { client: message.client, protocolVersion: message.protocolVersion },
          "client connected",
        );
        this.send({ type: "daemon.ready", ...this.state.info() });
        this.workspaceMessage(message);
        return;
      }
    }
  }

  private send(message: DaemonMessage): void {
    if (this.socket.readyState === this.socket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  /** Sends a structured error and closes the socket. Used for unrecoverable handshake failures. */
  private fail(error: ProtocolError): void {
    this.log.warn({ code: error.code }, error.message);
    this.send({ type: "error", error });
    this.socket.close(CLOSE_PROTOCOL_ERROR, error.code);
  }
}

function decodeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // fails schema validation downstream with a clear issue
  }
}

/** Returns the requested protocol version if it is one this daemon does not speak, else `null`. */
function unsupportedProtocolVersion(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const { type, protocolVersion } = value as Record<string, unknown>;
  if (type !== "client.hello" || typeof protocolVersion !== "string") return null;
  return (PROTOCOL_VERSIONS as readonly string[]).includes(protocolVersion)
    ? null
    : protocolVersion;
}
