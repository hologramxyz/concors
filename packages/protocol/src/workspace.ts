import { z } from "zod";
import {
  SavedTerminalProfileSchema,
  TerminalProfileInputSchema,
  TerminalProfileIdSchema,
} from "./terminal-profiles.ts";

/** The daemon moves chats between workspaces: `tab.transfer`, and the agent operation `move`. */
export const CHAT_MOVE_CAPABILITY = "chat-move";
/** A chat's schedules move with it to another workspace, so a scheduled chat can move too. */
export const SCHEDULE_FOLLOWS_CHAT_CAPABILITY = "schedule-follows-chat";
/** The daemon accepts `pane.transfer`, which moves a pane into another tab of its workspace. */
export const PANE_TRANSFER_CAPABILITY = "pane-transfer";
/**
 * The daemon's `pane.transfer` also takes `targetProjectId` and `newTab`: a chat pane moves into a
 * tab of another workspace, or out into a tab of its own in any workspace.
 */
export const PANE_TRANSFER_WORKSPACE_CAPABILITY = "pane-transfer-workspace";
/** The daemon accepts `pane.rename` and keeps pane names. */
export const PANE_RENAME_CAPABILITY = "pane-rename";
/** The daemon accepts `project.rename` and stops a renamed workspace following its shell's folder. */
export const PROJECT_RENAME_CAPABILITY = "project-rename";
/**
 * The daemon accepts `project.close` and `project.reopen`: a closed workspace keeps its tabs and
 * chats, and opening its folder again brings them back. Older daemons only remove workspaces.
 */
export const PROJECT_CLOSE_CAPABILITY = "project-close";
/** The daemon keeps each workspace's pinned artifacts and accepts `artifact.pin`/`artifact.unpin`. */
export const ARTIFACT_PINS_CAPABILITY = "artifact-pins";
/**
 * The daemon keeps chat panes that show a chat on another machine (`remote` on a pane, from
 * `tab.create` and `pane.split`), and never starts a chat of its own in one.
 */
export const REMOTE_CHAT_PANES_CAPABILITY = "remote-chat-panes";
/** A machine-owned Supervisor conversation, outside the user's workspace list. */
export const SUPERVISOR_CAPABILITY = "supervisor-v1";

const Id = z.string().uuid();
const Name = z.string().trim().min(1).max(120);
const Version = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const PaneProfileSchema = z.enum(["shell", "chat", "codex", "claude", "opencode"]);
export type PaneProfile = z.infer<typeof PaneProfileSchema>;

/**
 * A chat someone shared from their own machine, shown in a pane of this one. The pane only points
 * at it: the app reaches that machine with the viewer's own machine token, and that machine decides
 * what they may see and do. Whose machine it is and the chat's name are kept for when it cannot be
 * reached ("Dashk's machine is offline").
 */
export const RemoteChatSchema = z.object({
  machineId: z.string().trim().min(1).max(128),
  projectId: z.string().uuid(),
  sessionId: z.string().uuid(),
  owner: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(120),
});
export type RemoteChat = z.infer<typeof RemoteChatSchema>;

export const LayoutNodeSchema = z.discriminatedUnion("kind", [
  z.object({
    id: Id,
    kind: z.literal("pane"),
    /** Set by the user; without it the pane is titled after its agent or profile. */
    name: Name.optional(),
    profile: PaneProfileSchema,
    terminalProfile: SavedTerminalProfileSchema.optional(),
    sessionId: Id.nullable(),
    directory: z.string().min(1).max(4096).optional(),
    /** A chat on another machine; such a pane never holds a session of this machine. */
    remote: RemoteChatSchema.optional(),
  }),
  z.object({
    id: Id,
    kind: z.literal("split"),
    axis: z.enum(["horizontal", "vertical"]),
    before: z.boolean().optional(),
    ratio: z.number().min(0.1).max(0.9),
    first: Id,
    second: Id,
  }),
]);
export type LayoutNode = z.infer<typeof LayoutNodeSchema>;
/** How many artifacts one workspace keeps pinned. */
export const ARTIFACT_PIN_LIMIT = 32;
/**
 * Something a person pinned to a workspace's Artifacts, so it stays at hand on every device: a file
 * in the workspace's folder (by its path from that folder), or a preview its server runs (by port,
 * with the name it had when pinned, shown while it is not running).
 */
export const ArtifactPinSchema = z.discriminatedUnion("kind", [
  z.object({
    id: Id,
    kind: z.literal("file"),
    path: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .refine(
        (path) =>
          !/^([\\/]|[A-Za-z]:)/.test(path) && !path.split(/[\\/]/).some((part) => part === ".."),
        "A pinned file must be inside its workspace",
      ),
  }),
  z.object({
    id: Id,
    kind: z.literal("preview"),
    port: z.number().int().min(1).max(65535),
    name: Name,
  }),
]);
export type ArtifactPin = z.infer<typeof ArtifactPinSchema>;
export const WorkspaceTabSchema = z.object({
  id: Id,
  name: Name,
  root: Id,
  nodes: z.array(LayoutNodeSchema).min(1).max(63),
});
export type WorkspaceTab = z.infer<typeof WorkspaceTabSchema>;
export const WorkspaceProjectSchema = z.object({
  id: Id,
  name: Name,
  directory: z.string().min(1).max(4096),
  directoryMode: z.enum(["follow", "pinned"]).optional(),
  followPaneId: Id.optional(),
  /** Set when the user named the workspace; the name then stays put when its folder changes. */
  renamed: z.literal(true).optional(),
  version: Version,
  tabs: z.array(WorkspaceTabSchema).max(32),
  /** Newest first. Absent until something is pinned, and on daemons without "artifact-pins". */
  pins: z.array(ArtifactPinSchema).max(ARTIFACT_PIN_LIMIT).optional(),
});
export type WorkspaceProject = z.infer<typeof WorkspaceProjectSchema>;
/** A closed workspace, kept by the daemon until its folder is opened again. */
export const ClosedProjectSchema = z.object({
  id: Id,
  name: Name,
  directory: z.string().min(1).max(4096),
  closedAt: z.string().datetime(),
});
export type ClosedProject = z.infer<typeof ClosedProjectSchema>;

/** The automatic name of a workspace: the last segment of its folder. */
export function folderName(directory: string): string {
  return directory.split(/[\\/]/).filter(Boolean).at(-1)?.trim().slice(0, 120) || "Workspace";
}
export const WorkspaceSnapshotSchema = z.object({
  schemaVersion: z.literal(1),
  machineId: Id,
  epoch: Id,
  revision: Version,
  terminalProfiles: z.array(SavedTerminalProfileSchema).max(64).optional(),
  projects: z.array(WorkspaceProjectSchema).max(64),
  /** Private chat container: reuses pane/session bindings without becoming a user workspace. */
  supervisor: WorkspaceProjectSchema.optional(),
  /** Newest first. Absent from daemons without the "project-close" capability. */
  closedProjects: z.array(ClosedProjectSchema).max(64).optional(),
  selection: z.object({ projectId: Id, tabId: Id.nullable() }).nullable(),
});
export type WorkspaceSnapshot = z.infer<typeof WorkspaceSnapshotSchema>;

/** Session plumbing includes the Supervisor; workspace lists and project tools deliberately do not. */
export function sessionProjects(workspace: WorkspaceSnapshot): WorkspaceProject[] {
  return workspace.supervisor ? [...workspace.projects, workspace.supervisor] : workspace.projects;
}

const ProjectTarget = { projectId: Id, expectedVersion: Version };
const TabTarget = { ...ProjectTarget, tabId: Id };
export const WorkspaceOperationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("terminal-profile.save"),
    profile: TerminalProfileInputSchema,
    expectedVersion: Version.nullable(),
  }),
  z.object({
    kind: z.literal("terminal-profile.remove"),
    profileId: TerminalProfileIdSchema,
    expectedVersion: Version,
  }),
  z.object({
    kind: z.literal("project.add"),
    projectId: Id,
    name: Name,
    directory: z.string().trim().min(1).max(4096),
    directoryMode: z.enum(["follow", "pinned"]).optional(),
  }),
  z.object({ kind: z.literal("project.remove"), ...ProjectTarget }),
  // Both need the "project-close" capability. Closing keeps the workspace's tabs and chats.
  z.object({ kind: z.literal("project.close"), ...ProjectTarget }),
  z.object({ kind: z.literal("project.reopen"), projectId: Id }),
  // `null` returns to the folder's name. Daemons without the "project-rename" capability reject this.
  z.object({ kind: z.literal("project.rename"), ...ProjectTarget, name: Name.nullable() }),
  // Both need the "artifact-pins" capability. Pinning what is already pinned changes nothing.
  z.object({ kind: z.literal("artifact.pin"), ...ProjectTarget, pin: ArtifactPinSchema }),
  z.object({ kind: z.literal("artifact.unpin"), ...ProjectTarget, pinId: Id }),
  z.object({
    kind: z.literal("tab.create"),
    terminalProfileId: TerminalProfileIdSchema.optional(),
    sourcePaneId: Id.optional(),
    ...ProjectTarget,
    tabId: Id,
    paneId: Id,
    name: Name,
    profile: PaneProfileSchema,
    /** Needs "remote-chat-panes"; the profile must be "chat". */
    remote: RemoteChatSchema.optional(),
  }),
  z.object({ kind: z.literal("tab.rename"), ...TabTarget, name: Name }),
  z.object({ kind: z.literal("tab.move"), ...TabTarget, index: z.number().int().min(0).max(31) }),
  z.object({ kind: z.literal("tab.transfer"), ...TabTarget, targetProjectId: Id }),
  z.object({ kind: z.literal("tab.close"), ...TabTarget }),
  z.object({
    kind: z.literal("pane.split"),
    terminalProfileId: TerminalProfileIdSchema.optional(),
    ...TabTarget,
    paneId: Id,
    newPaneId: Id,
    splitId: Id,
    axis: z.enum(["horizontal", "vertical"]),
    before: z.boolean().optional(),
    profile: PaneProfileSchema,
    /** Needs "remote-chat-panes"; the profile must be "chat". */
    remote: RemoteChatSchema.optional(),
  }),
  z.object({ kind: z.literal("pane.close"), ...TabTarget, paneId: Id }),
  // `null` clears a custom name. Daemons without the "pane-rename" capability reject this.
  z.object({ kind: z.literal("pane.rename"), ...TabTarget, paneId: Id, name: Name.nullable() }),
  z.object({
    kind: z.literal("pane.move"),
    ...TabTarget,
    paneId: Id,
    targetPaneId: Id,
    scope: z.enum(["pane", "workspace"]).optional(),
    placement: z.enum(["center", "left", "right", "top", "bottom"]),
    splitId: Id,
  }),
  z.object({
    kind: z.literal("pane.transfer"),
    ...TabTarget,
    paneId: Id,
    /** The tab it joins, or with `newTab` the ID of the tab it gets to itself. */
    targetTabId: Id,
    splitId: Id,
    /** Another workspace to move it to; only chats can leave theirs. */
    targetProjectId: Id.optional(),
    newTab: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("pane.resize"),
    ...TabTarget,
    splitId: Id,
    ratio: z.number().min(0.1).max(0.9),
  }),
  z.object({
    kind: z.literal("pane.configure"),
    terminalProfileId: TerminalProfileIdSchema.optional(),
    ...TabTarget,
    paneId: Id,
    profile: PaneProfileSchema,
  }),
  z.object({ kind: z.literal("selection.set"), projectId: Id, tabId: Id.nullable() }),
]);
export type WorkspaceOperation = z.infer<typeof WorkspaceOperationSchema>;

export const WorkspaceCommandSchema = z.object({
  type: z.literal("workspace.command"),
  commandId: Id,
  epoch: Id,
  operation: WorkspaceOperationSchema,
});
export type WorkspaceCommand = z.infer<typeof WorkspaceCommandSchema>;
export const WorkspaceSubscribeSchema = z.object({ type: z.literal("workspace.subscribe") });
export const WorkspaceSnapshotMessageSchema = z.object({
  type: z.literal("workspace.snapshot"),
  snapshot: WorkspaceSnapshotSchema,
});
export const WorkspaceResultSchema = z.object({
  type: z.literal("workspace.result"),
  commandId: Id,
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("accepted"), revision: Version }),
    z.object({
      status: z.literal("rejected"),
      code: z.enum([
        "CONFLICT",
        "NOT_FOUND",
        "INVALID_OPERATION",
        "LIMIT_EXCEEDED",
        "INTERNAL_ERROR",
      ]),
      message: z.string(),
    }),
  ]),
});
export type WorkspaceResult = z.infer<typeof WorkspaceResultSchema>;
