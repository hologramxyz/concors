import {
  anyRole,
  fileRole,
  isPagePath,
  isSecretPath,
  roleAtLeast,
  sessionRole,
  workspaceRole,
  type AgentInfo,
  type AgentItem,
  type AgentRequest,
  type ClientMessage,
  type DaemonMessage,
  type FileRequest,
  type LayoutNode,
  type SessionChangesResult,
  type ShareRole,
  type WorkspaceOperation,
  type WorkspaceProject,
  type WorkspaceSnapshot,
} from "@concors/protocol";

import type { Identity } from "./identity.ts";

/*
 * What each person may do and see on this machine: one pure decision per request kind, and one
 * filter per message the daemon sends. The protocol endpoint applies both to every connection; the
 * rest of the daemon never sees a request the caller may not make.
 *
 * The rules (docs/sharing.md has the table):
 *
 * - The owner may do everything, except reach a chat someone else marked "Only me".
 * - Everyone else reaches only what their grants name. Watch reads: chats, the workspace's layout,
 *   files other than secrets. Steer also runs agents: messages, approvals, new chats, editing pages
 *   (Markdown and CSV). Admin also gets the terminal, every file including secrets, and the
 *   workspace's own settings. Machine-wide things (adding workspaces, providers, schedules,
 *   webhooks, bots, Supervisor, processes) stay the owner's.
 * - Anything not listed is denied. A chat or workspace that is not shared answers as if it did not
 *   exist.
 */

export interface AccessWorld {
  /** The workspace as stored, before any filtering. */
  snapshot(): WorkspaceSnapshot;
  agent(sessionId: string): AgentInfo | undefined;
  /** The workspace a terminal belongs to. */
  terminalProject(sessionId: string): string | undefined;
  /** The teammate who made a tab (access/desks.ts); the owner's when nobody claimed it. */
  tabOwner?(tabId: string): string | undefined;
}

export type Decision =
  { allow: true; message?: ClientMessage } | { allow: false; reason: string; notFound?: boolean };

const ALLOW: Decision = { allow: true };
const deny = (reason: string): Decision => ({ allow: false, reason });
const NOT_SHARED: Decision = {
  allow: false,
  reason: "This is not shared with you.",
  notFound: true,
};
const OWNER_ONLY = deny("Only the owner of this machine can do that.");

function needs(role: ShareRole | null, minimum: ShareRole): Decision {
  if (roleAtLeast(role, minimum)) return ALLOW;
  if (!role) return NOT_SHARED;
  if (minimum === "steer") return deny("You can watch here. Ask for Steer to do that.");
  return deny("Only Admins can do that here.");
}

/** Whether a chat is visible: shared with them, and not someone else's "Only me". */
export function canSeeSession(
  identity: Identity,
  agent: Pick<AgentInfo, "id" | "projectId" | "onlyMe" | "createdBy" | "supervisor" | "botId">,
): boolean {
  if (agent.onlyMe && agent.createdBy) {
    const mine = identity.owner
      ? agent.createdBy.owner === true || agent.createdBy.id === identity.person.id
      : agent.createdBy.id === identity.person.id && !agent.createdBy.owner;
    if (!mine) return false;
  }
  if (identity.owner) return true;
  // Supervisor and bots work for the owner, on the owner's AI login and reach, so even a bot's
  // chat in a shared workspace stays the owner's, like schedules and webhooks.
  if (agent.supervisor || agent.botId) return false;
  return roleAtLeast(sessionRole(identity.grants, agent.projectId, agent.id), "watch");
}

export function projectVisible(identity: Identity, projectId: string): boolean {
  return identity.owner || identity.grants.some((grant) => grant.p === projectId);
}

export const roleOn = (identity: Identity, projectId: string): ShareRole | null =>
  identity.owner ? "admin" : workspaceRole(identity.grants, projectId);

function paneVisible(
  identity: Identity,
  project: WorkspaceProject,
  pane: Extract<LayoutNode, { kind: "pane" }>,
  world: AccessWorld,
): boolean {
  // It points at a chat on another machine: the owner's own desk, nobody else's business.
  if (pane.remote) return identity.owner;
  if (pane.profile !== "chat")
    // A terminal pane, or a CLI agent running in one: that is the terminal.
    return roleAtLeast(roleOn(identity, project.id), "admin");
  if (!pane.sessionId) return roleAtLeast(roleOn(identity, project.id), "watch");
  const agent = world.agent(pane.sessionId);
  if (!agent) return roleAtLeast(roleOn(identity, project.id), "watch");
  return canSeeSession(identity, agent);
}

function filterProject(
  identity: Identity,
  project: WorkspaceProject,
  world: AccessWorld,
): WorkspaceProject {
  const tabs = project.tabs.filter((tab) =>
    tab.nodes.every((node) => node.kind !== "pane" || paneVisible(identity, project, node, world)),
  );
  if (tabs.length === project.tabs.length) return project;
  const panes = new Set(tabs.flatMap((tab) => tab.nodes.map((node) => node.id)));
  const { followPaneId, ...rest } = project;
  return {
    ...rest,
    ...(followPaneId && panes.has(followPaneId) ? { followPaneId } : {}),
    tabs,
  };
}

/**
 * The workspace as someone may see it. A tab shows only when everything in it may be seen: a tab
 * that holds a hidden chat, or a terminal for someone without Admin, is left out whole rather than
 * shown with holes. Non-owners see neither closed workspaces nor terminal profiles nor Supervisor,
 * and their selection is their own (`selection`, kept per person by the caller).
 */
export function filterSnapshot(
  identity: Identity,
  snapshot: WorkspaceSnapshot,
  world: AccessWorld,
  selection: WorkspaceSnapshot["selection"] = null,
): WorkspaceSnapshot {
  if (identity.owner)
    return {
      ...snapshot,
      projects: snapshot.projects.map((project) => filterProject(identity, project, world)),
    };
  const projects = snapshot.projects
    .filter((project) => projectVisible(identity, project.id))
    .map((project) => {
      const filtered = filterProject(identity, project, world);
      const role = workspaceRole(identity.grants, project.id);
      const pins = filtered.pins?.filter((pin) =>
        pin.kind === "file"
          ? roleAtLeast(fileRole(identity.grants, project.id, pin.path), "watch") &&
            !isSecretPath(pin.path)
          : roleAtLeast(role, "watch"),
      );
      const { pins: _pins, ...rest } = filtered;
      return { ...rest, ...(pins?.length ? { pins } : {}) };
    });
  const {
    supervisor: _supervisor,
    closedProjects: _closed,
    terminalProfiles: _profiles,
    ...rest
  } = snapshot;
  const visibleSelection =
    selection && projects.some((project) => project.id === selection.projectId) ? selection : null;
  return { ...rest, projects, selection: visibleSelection };
}

/** Whether a (POSIX) path is the folder itself or inside it; process folders come from Linux. */
const inside = (path: string, root: string) =>
  path === root || path.startsWith(root.endsWith("/") ? root : `${root}/`);

/**
 * Whether someone may open a preview: the web server listening on a port of this machine, whose
 * process runs in `directory`. The owner may open any. Anyone else only one that runs in a
 * workspace shared with them (at Watch or more), or in the folder of a chat shared with them that
 * they can see. A server whose folder is unknown is the owner's alone. The gateway asks this for
 * every preview request (hosting/gateway.ts), so a guessed address opens nothing.
 */
export function canOpenPreview(
  identity: Identity,
  directory: string | null,
  world: AccessWorld,
): boolean {
  if (identity.owner) return true;
  // A watch link reads one chat only; the cards and direct message connections are the gateway's.
  if (identity.channel) return false;
  if (!directory) return false;
  // The innermost workspace holds it, as the sidebar's Artifacts keeps it with that workspace.
  const project = world
    .snapshot()
    .projects.filter((item) => inside(directory, item.directory))
    .sort((a, b) => b.directory.length - a.directory.length)[0];
  if (project && roleAtLeast(workspaceRole(identity.grants, project.id), "watch")) return true;
  return identity.grants.some((grant) => {
    if (!grant.s || !roleAtLeast(grant.r, "watch")) return false;
    const agent = world.agent(grant.s);
    return (
      !!agent &&
      agent.projectId === grant.p &&
      !!agent.directory &&
      canSeeSession(identity, agent) &&
      inside(directory, agent.directory)
    );
  });
}

/** Only the owner rearranges the owner's tabs; a teammate rearranges the tabs they made. */
function ownsTab(identity: Identity, tabId: string, world: AccessWorld): boolean {
  return identity.owner || world.tabOwner?.(tabId) === identity.person.id;
}
const NOT_YOUR_TAB = deny("That tab belongs to someone else. Make a tab of your own.");

function findTab(view: WorkspaceSnapshot, projectId: string, tabId: string) {
  return view.projects
    .find((project) => project.id === projectId)
    ?.tabs.find((tab) => tab.id === tabId);
}

function hasPane(view: WorkspaceSnapshot, projectId: string, tabId: string, paneId: string) {
  return !!findTab(view, projectId, tabId)?.nodes.some((node) => node.id === paneId);
}

/** Layout edits by someone other than the owner: Steer on the workspace, on what they can see. */
export function authorizeWorkspaceOperation(
  identity: Identity,
  operation: WorkspaceOperation,
  world: AccessWorld,
): Decision {
  if (identity.owner) return ALLOW;
  // Chats from other machines are put on one's own machine's desk, where one is its owner.
  if ((operation.kind === "tab.create" || operation.kind === "pane.split") && operation.remote)
    return OWNER_ONLY;
  const view = filterSnapshot(identity, world.snapshot(), world);
  switch (operation.kind) {
    case "selection.set":
      return view.projects.some((project) => project.id === operation.projectId)
        ? ALLOW
        : NOT_SHARED;
    case "terminal-profile.save":
    case "terminal-profile.remove":
    case "project.add":
    case "project.reopen":
    case "project.remove":
      return OWNER_ONLY;
    case "project.close":
    case "project.rename":
      return needs(roleOn(identity, operation.projectId), "admin");
    case "artifact.pin":
    case "artifact.unpin":
      return needs(roleOn(identity, operation.projectId), "steer");
    case "tab.create": {
      const role = roleOn(identity, operation.projectId);
      if (operation.profile !== "chat" || operation.terminalProfileId) return needs(role, "admin");
      if (
        operation.sourcePaneId &&
        !view.projects
          .find((project) => project.id === operation.projectId)
          ?.tabs.some((tab) => tab.nodes.some((node) => node.id === operation.sourcePaneId))
      )
        return NOT_SHARED;
      return needs(role, "steer");
    }
    case "tab.rename":
    case "tab.move":
    case "tab.close":
      if (!findTab(view, operation.projectId, operation.tabId)) return NOT_SHARED;
      if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
      return needs(roleOn(identity, operation.projectId), "steer");
    case "tab.transfer": {
      if (!findTab(view, operation.projectId, operation.tabId)) return NOT_SHARED;
      if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
      const here = needs(roleOn(identity, operation.projectId), "steer");
      return here.allow ? needs(roleOn(identity, operation.targetProjectId), "steer") : here;
    }
    case "pane.split":
      if (!hasPane(view, operation.projectId, operation.tabId, operation.paneId)) return NOT_SHARED;
      if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
      return needs(
        roleOn(identity, operation.projectId),
        operation.profile !== "chat" || operation.terminalProfileId ? "admin" : "steer",
      );
    case "pane.configure":
      if (!hasPane(view, operation.projectId, operation.tabId, operation.paneId)) return NOT_SHARED;
      if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
      return needs(
        roleOn(identity, operation.projectId),
        operation.profile !== "chat" || operation.terminalProfileId ? "admin" : "steer",
      );
    case "pane.close":
    case "pane.rename":
      if (!hasPane(view, operation.projectId, operation.tabId, operation.paneId)) return NOT_SHARED;
      if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
      return needs(roleOn(identity, operation.projectId), "steer");
    case "pane.move":
      if (
        !hasPane(view, operation.projectId, operation.tabId, operation.paneId) ||
        !hasPane(view, operation.projectId, operation.tabId, operation.targetPaneId)
      )
        return NOT_SHARED;
      if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
      return needs(roleOn(identity, operation.projectId), "steer");
    case "pane.resize":
      if (!findTab(view, operation.projectId, operation.tabId)) return NOT_SHARED;
      if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
      return needs(roleOn(identity, operation.projectId), "steer");
    case "pane.transfer": {
      if (!hasPane(view, operation.projectId, operation.tabId, operation.paneId)) return NOT_SHARED;
      const target = operation.targetProjectId ?? operation.projectId;
      if (!operation.newTab && !findTab(view, target, operation.targetTabId)) return NOT_SHARED;
      if (
        !ownsTab(identity, operation.tabId, world) ||
        (!operation.newTab && !ownsTab(identity, operation.targetTabId, world))
      )
        return NOT_YOUR_TAB;
      const here = needs(roleOn(identity, operation.projectId), "steer");
      return here.allow ? needs(roleOn(identity, target), "steer") : here;
    }
  }
}

type AgentOperation = AgentRequest["operation"];
const WATCH_AGENT: ReadonlySet<AgentOperation["kind"]> = new Set([
  "read",
  "list-messages",
  "read-attachment",
  "child-history",
  "mcp-status",
  "seen",
  "open-session",
  "provider-catalog",
]);
const STEER_AGENT: ReadonlySet<AgentOperation["kind"]> = new Set([
  "send",
  "steer",
  "queue-add",
  "queue-remove",
  "queue-steer",
  "queue-pause",
  "interrupt",
  "respond",
  "command",
  "implement-plan",
  "pin",
  "switch-provider",
  "fork-session",
  "account",
  "refresh-models",
]);
const ADMIN_AGENT: ReadonlySet<AgentOperation["kind"]> = new Set([
  "mcp-auth",
  "sessions-list",
  "import-session",
  "resume-session",
  "delete",
  "usage",
]);
/** What makes a bot's chat act: a bot works for the owner, with the owner's reach. */
const RUNS_AGENT: ReadonlySet<AgentOperation["kind"]> = new Set([
  "send",
  "steer",
  "queue-add",
  "queue-steer",
  "command",
  "implement-plan",
  "respond",
  "fork-session",
  "switch-provider",
]);

export function authorizeAgentOperation(
  identity: Identity,
  operation: AgentOperation,
  world: AccessWorld,
): Decision {
  if (operation.kind === "start") {
    if (identity.owner) return ALLOW;
    const view = filterSnapshot(identity, world.snapshot(), world);
    if (!hasPane(view, operation.projectId, operation.tabId, operation.paneId)) return NOT_SHARED;
    if (!ownsTab(identity, operation.tabId, world)) return NOT_YOUR_TAB;
    return needs(roleOn(identity, operation.projectId), "steer");
  }
  const agent = world.agent(operation.sessionId);
  if (!agent || !canSeeSession(identity, agent)) return NOT_SHARED;
  if (operation.kind === "privacy") {
    const creator = agent.createdBy;
    const mine = creator
      ? identity.owner
        ? creator.owner === true || creator.id === identity.person.id
        : creator.id === identity.person.id && !creator.owner
      : identity.owner;
    return mine ? ALLOW : deny("Only the person who started this chat can change who sees it.");
  }
  if (identity.owner) return ALLOW;
  if (agent.botId && RUNS_AGENT.has(operation.kind))
    return deny("Only the owner of this machine can message its bots for now.");
  const role = sessionRole(identity.grants, agent.projectId, agent.id);
  if (operation.kind === "respond") {
    // Commands and secret files need an Admin to approve; Steer answers everything else.
    const pending = agent.pending.find((each) => each.id === operation.pendingId);
    if (pending?.adminOnly && roleAtLeast(role, "steer") && !roleAtLeast(role, "admin"))
      return deny(
        pending.adminOnly === "command"
          ? "Only an Admin can allow commands in this chat."
          : "Only an Admin can allow secret files in this chat.",
      );
  }
  if (WATCH_AGENT.has(operation.kind)) return needs(role, "watch");
  if (STEER_AGENT.has(operation.kind)) return needs(role, "steer");
  if (ADMIN_AGENT.has(operation.kind)) return needs(role, "admin");
  switch (operation.kind) {
    case "configure":
      // Approvals are what Steer is trusted with; turning them off is the workspace Admin's call.
      return needs(
        role,
        operation.settings.mode !== (agent.settings?.mode ?? "default") ? "admin" : "steer",
      );
    case "rewind":
      return needs(role, operation.mode === "conversation" ? "steer" : "admin");
    case "move": {
      const here = needs(role, "admin");
      return here.allow ? needs(roleOn(identity, operation.projectId), "admin") : here;
    }
    default:
      return deny("That is not available to people this machine is shared with.");
  }
}

type FileOperation = FileRequest["operation"];

export function authorizeFileOperation(identity: Identity, operation: FileOperation): Decision {
  if (identity.owner) return ALLOW;
  if (!projectVisible(identity, operation.projectId)) return NOT_SHARED;
  const workspace = workspaceRole(identity.grants, operation.projectId);
  // Another of the workspace's folders is part of the workspace, not of a single shared file.
  if (operation.directory !== undefined && !roleAtLeast(workspace, "watch")) return NOT_SHARED;
  const role = fileRole(identity.grants, operation.projectId, operation.path);
  const secret = isSecretPath(operation.path);
  switch (operation.kind) {
    case "project-icon":
    case "list":
    case "locate":
      return needs(workspace, "watch");
    case "read":
    case "preview":
    case "download":
    case "download-range":
      if (secret && !roleAtLeast(role, "admin"))
        return roleAtLeast(role, "watch") ? deny("Only Admins can open secrets.") : NOT_SHARED;
      return needs(role, "watch");
    case "create":
      if (operation.entryKind === "directory" || secret || !isPagePath(operation.path))
        return needs(role, "admin");
      return needs(role, "steer");
    case "write":
    case "editing":
      // Saying "I am editing this page" is part of editing it: Steer for pages, Admin otherwise.
      if (secret || !isPagePath(operation.path)) return needs(role, "admin");
      return needs(role, "steer");
  }
}

/**
 * Every request a connection may send, by kind. The owner may send anything (and is still kept out
 * of other people's "Only me" chats); everyone else gets what their grants allow and nothing that
 * is not listed.
 */
export function authorize(
  identity: Identity,
  message: ClientMessage,
  world: AccessWorld,
): Decision {
  // The gateway following chats for session cards, or for push notifications, only listens.
  if (identity.channel === "cards" || identity.channel === "attention")
    return message.type === "client.hello" || message.type === "workspace.subscribe"
      ? ALLOW
      : deny("This connection only follows chats.");
  // The gateway answering a direct message tag may ask a bot to answer, and nothing else.
  if (identity.channel === "dm")
    return message.type === "client.hello" ||
      message.type === "workspace.subscribe" ||
      (message.type === "bot.request" && message.operation.kind === "answer-tag")
      ? ALLOW
      : deny("A direct message can only ask a bot to answer.");
  if (message.type === "bot.request" && message.operation.kind === "answer-tag")
    return deny("Bots answer direct messages through Concors.");
  if (identity.channel === "link") return authorizeWatchLink(identity, message, world);
  switch (message.type) {
    case "client.hello":
    case "host.subscribe":
    case "workspace.subscribe":
    case "theme.request":
      return ALLOW;
    case "workspace.command":
      return authorizeWorkspaceOperation(identity, message.operation, world);
    case "agent.request":
      return authorizeAgentOperation(identity, message.operation, world);
    case "file.request":
      return authorizeFileOperation(identity, message.operation);
    case "changes.request": {
      const agent = world.agent(message.operation.sessionId);
      if (!agent || !canSeeSession(identity, agent)) return NOT_SHARED;
      if (identity.owner) return ALLOW;
      const role = sessionRole(identity.grants, agent.projectId, agent.id);
      switch (message.operation.kind) {
        case "list":
          return needs(role, "watch");
        case "clear":
        case "overlap":
          return needs(role, "steer");
        case "commit":
        case "open-pr":
        case "clear-merged":
          // Commits and pull requests go out under the owner's Git identity and GitHub account;
          // clearing merged edits fetches with the owner's Git credentials.
          return needs(role, "admin");
      }
      return deny("That is not available here.");
    }
    case "pull-request.request": {
      if (identity.owner) return ALLOW;
      const operation = message.operation;
      if (operation.kind === "list") {
        // Only shared workspaces are looked up; the rest are left out of the request.
        const projects = operation.projects.filter((project) =>
          roleAtLeast(roleOn(identity, project.projectId), "watch"),
        );
        return { allow: true, message: { ...message, operation: { ...operation, projects } } };
      }
      const role = roleOn(identity, operation.projectId);
      // Merging, closing and commenting act as the owner's GitHub account.
      return needs(role, operation.kind === "detail" ? "watch" : "admin");
    }
    case "terminal.request": {
      if (identity.owner) return ALLOW;
      const operation = message.operation;
      if (operation.kind === "list") return ALLOW;
      if (operation.kind === "start" || operation.kind === "bind") {
        const role = needs(roleOn(identity, operation.projectId), "admin");
        if (!role.allow) return role;
        return (operation.kind === "bind" && operation.newTab) ||
          ownsTab(identity, operation.tabId, world)
          ? ALLOW
          : NOT_YOUR_TAB;
      }
      const projectId = world.terminalProject(operation.sessionId);
      if (!projectId) return NOT_SHARED;
      return needs(roleOn(identity, projectId), "admin");
    }
    case "terminal.input": {
      if (identity.owner) return ALLOW;
      const projectId = world.terminalProject(message.sessionId);
      if (!projectId) return NOT_SHARED;
      return needs(roleOn(identity, projectId), "admin");
    }
    case "provider.request":
      if (identity.owner) return ALLOW;
      // The list says which agents this machine offers; signing in is to one's own account.
      if (message.operation.kind === "list") return ALLOW;
      if (message.operation.kind === "account") return needs(anyRole(identity.grants), "steer");
      return OWNER_ONLY;
    case "upload.request":
    case "upload.chunk":
    case "dictation.request":
    case "dictation.audio":
      // Files and voice for a message: whoever may send one somewhere.
      return identity.owner ? ALLOW : needs(anyRole(identity.grants), "steer");
    case "project.request":
    case "schedule.request":
    case "trigger.request":
    case "bot.request":
    case "supervisor.request":
    case "resource.request":
      // Schedules, webhooks and bots run on the machine owner's AI login and reach across
      // workspaces, so they stay the owner's until they can run as the person who set them up.
      return identity.owner ? ALLOW : OWNER_ONLY;
  }
}

/** What a watch link's connection may read of its one chat: the conversation, nothing else. */
const LINK_AGENT: ReadonlySet<AgentOperation["kind"]> = new Set([
  "read",
  "list-messages",
  "read-attachment",
  "child-history",
  "seen",
]);
const LINK_ONLY = deny("A watch link shows this chat only.");

/**
 * Someone who opened a chat's watch link: they read that chat, live, and nothing else. No files,
 * terminal, previews, changes, providers or uploads, even what a Watch share would allow, since the
 * link was made to show the conversation.
 */
function authorizeWatchLink(
  identity: Identity,
  message: ClientMessage,
  world: AccessWorld,
): Decision {
  switch (message.type) {
    case "client.hello":
    case "workspace.subscribe":
    case "theme.request":
      return ALLOW;
    case "agent.request": {
      const operation = message.operation;
      if (operation.kind === "start") return LINK_ONLY;
      const agent = world.agent(operation.sessionId);
      if (!agent || !canSeeSession(identity, agent)) return NOT_SHARED;
      return LINK_AGENT.has(operation.kind) ? ALLOW : LINK_ONLY;
    }
    default:
      return LINK_ONLY;
  }
}

/** Whether someone below Admin on a file that holds secrets would see its contents. */
const secretHidden = (identity: Identity, projectId: string | undefined, path: string) =>
  !identity.owner &&
  isSecretPath(path) &&
  !(projectId && roleAtLeast(fileRole(identity.grants, projectId, path), "admin"));

/**
 * A chat's file step as someone may see it: when it read or edited a secret file they may not
 * open, the file's diff, and the step's raw input and output (which hold the same contents), are
 * left out. The path stays, so the step still says what the agent touched.
 */
export function withoutSecretContents(
  identity: Identity,
  projectId: string,
  item: AgentItem,
): AgentItem {
  const files = item.presentation?.files;
  if (!files?.some((file) => secretHidden(identity, projectId, file.path))) return item;
  const { input: _input, output: _output, ...presentation } = item.presentation ?? {};
  return {
    ...item,
    detail: "",
    presentation: {
      ...presentation,
      type: item.presentation?.type ?? "files",
      files: files.map((file) =>
        secretHidden(identity, projectId, file.path) ? { ...file, diff: "" } : file,
      ),
    },
  };
}

/**
 * A session's changed files as someone may see them: secret files keep their path and line counts,
 * and their diff only for Admins, as opening them is.
 */
function changesFor(
  identity: Identity,
  message: SessionChangesResult,
  world: AccessWorld,
): SessionChangesResult {
  if (message.outcome.status !== "listed") return message;
  const changes = message.outcome.changes;
  const projectId = world.agent(changes.sessionId)?.projectId;
  const hidden = (path: string | undefined) =>
    path !== undefined && secretHidden(identity, projectId, path);
  if (!changes.files.some((file) => hidden(file.path) || hidden(file.from))) return message;
  return {
    ...message,
    outcome: {
      ...message.outcome,
      changes: {
        ...changes,
        files: changes.files.map((file) => {
          if (!hidden(file.path) && !hidden(file.from)) return file;
          const { truncated: _truncated, ...rest } = file;
          return { ...rest, diff: "" };
        }),
      },
    },
  };
}

/**
 * What a connection receives of a message the daemon sends: the message, a narrowed copy, or
 * nothing. Broadcasts the person may not see are dropped; anything unclassified is dropped too.
 */
export function filterOutgoing(
  identity: Identity,
  message: DaemonMessage,
  world: AccessWorld,
  selection: WorkspaceSnapshot["selection"] = null,
): DaemonMessage | null {
  if (identity.channel === "cards" || identity.channel === "attention") {
    // Workspace names only, for the names kept with shares: no tabs, panes, pins or folders.
    if (message.type === "workspace.snapshot")
      return {
        ...message,
        snapshot: {
          schemaVersion: message.snapshot.schemaVersion,
          machineId: message.snapshot.machineId,
          epoch: message.snapshot.epoch,
          revision: message.snapshot.revision,
          projects: message.snapshot.projects.map((project) => ({
            id: project.id,
            name: project.name,
            directory: "/",
            version: project.version,
            tabs: [],
          })),
          selection: null,
        },
      };
    // Chats' states, every one (a card of an Only me chat must say whose it is), and the handshake.
    return message.type === "agent.list" ||
      message.type === "agent.state" ||
      message.type === "daemon.ready" ||
      message.type === "daemon.heartbeat" ||
      message.type === "error"
      ? message
      : null;
  }
  switch (message.type) {
    case "agent.list": {
      const agents = message.agents.filter((agent) => canSeeSession(identity, agent));
      const retired = message.retired?.filter((agent) => canSeeSession(identity, agent));
      return { ...message, agents, ...(retired ? { retired } : {}) };
    }
    case "agent.state":
      return canSeeSession(identity, message.agent) ? message : null;
    case "agent.item": {
      const agent = world.agent(message.item.sessionId);
      if (!agent || !canSeeSession(identity, agent)) return null;
      const item = withoutSecretContents(identity, agent.projectId, message.item);
      return item === message.item ? message : { ...message, item };
    }
    case "file.activity": {
      // A watch link shows the conversation only; everyone else sees edits and origins of files
      // they may read, from chats they may see.
      if (identity.channel === "link") return { ...message, editing: [], origins: [] };
      const readable = (projectId: string, path: string) =>
        identity.owner ||
        (roleAtLeast(fileRole(identity.grants, projectId, path), "watch") && !isSecretPath(path));
      return {
        ...message,
        editing: message.editing.filter((editor) => readable(editor.projectId, editor.path)),
        origins: message.origins.filter((origin) => {
          const agent = world.agent(origin.sessionId);
          return (
            !!agent &&
            agent.projectId === origin.projectId &&
            canSeeSession(identity, agent) &&
            readable(origin.projectId, origin.path)
          );
        }),
      };
    }
    case "workspace.snapshot":
      return {
        ...message,
        snapshot: filterSnapshot(
          identity,
          message.snapshot,
          world,
          identity.owner ? message.snapshot.selection : selection,
        ),
      };
    default:
      break;
  }
  if (identity.owner) return message;
  const admin = (projectId: string | undefined) =>
    !!projectId && roleAtLeast(workspaceRole(identity.grants, projectId), "admin");
  switch (message.type) {
    case "terminal.state":
      return admin(message.session.projectId) ? message : null;
    case "terminal.snapshot":
      return admin(message.session.projectId) ? message : null;
    case "terminal.output":
    case "terminal.owner":
    case "terminal.error":
      return admin(world.terminalProject(message.sessionId)) ? message : null;
    case "terminal.result":
      return message.outcome.status === "ok"
        ? {
            ...message,
            outcome: {
              ...message.outcome,
              sessions: message.outcome.sessions.filter((session) => admin(session.projectId)),
            },
          }
        : message;
    case "project.setups":
      return { ...message, setups: [] };
    case "changes.result":
      return changesFor(identity, message, world);
    case "resource.result":
    case "supervisor.result":
    case "schedule.result":
    case "trigger.result":
      // These requests are the owner's. Whoever else asked hears the plain refusal at once instead
      // of waiting for an answer that never comes; anything the owner would be sent stays theirs.
      return message.outcome.status === "error" ? message : null;
    case "agent.result": {
      if (message.outcome.status !== "ok") return message;
      const { conversation, childItems } = message.outcome;
      const projectId = conversation.agent.projectId;
      const clean = (item: AgentItem) => withoutSecretContents(identity, projectId, item);
      return {
        ...message,
        outcome: {
          ...message.outcome,
          conversation: { ...conversation, items: conversation.items.map(clean) },
          ...(childItems ? { childItems: childItems.map(clean) } : {}),
        },
      };
    }
    case "access.state":
      // A watch link shows its one conversation. Its connection still learns its own read-only
      // grant (the app shows the chat as watch-only from it), but not who else is on the machine.
      return identity.channel === "link" ? { ...message, present: [], members: [] } : message;
    case "host.usage":
      // Nor the machine's load.
      return identity.channel === "link" ? null : message;
    case "daemon.ready":
    case "daemon.heartbeat":
    case "auth.refreshed":
    case "error":
    case "workspace.result":
    case "project.result":
    case "file.result":
    case "provider.result":
    case "theme.result":
    case "pull-request.result":
    case "bot.result":
    case "dictation.result":
    case "dictation.model":
    case "dictation.transcript":
    case "dictation.error":
    case "upload.result":
    case "upload.progress":
    case "upload.error":
      // Answers go only to whoever asked, and only after their request was allowed. Of people
      // the machine is shared with, only a direct message connection may ask a bot anything.
      return message;
    default:
      return null;
  }
}
