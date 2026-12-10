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
/** A machine-owned Supervisor conversation, outside the user's workspace list. */
export const SUPERVISOR_CAPABILITY = "supervisor-v1";

const Id = z.string().uuid();
const Name = z.string().trim().min(1).max(120);
const Version = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const PaneProfileSchema = z.enum(["shell", "chat", "codex", "claude", "opencode"]);
export type PaneProfile = z.infer<typeof PaneProfileSchema>;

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
});
export type WorkspaceProject = z.infer<typeof WorkspaceProjectSchema>;
/**
 * An extra Supervisor ("bot"): its own private chat container, like `supervisor`, plus the
 * one-line role its instructions open with. The container's name is the bot's name and its ID is
 * the bot's ID.
 */
/** Bots take these shapes in the order they were made, then the list repeats. */
export const BOT_SHAPES = ["square", "triangle", "diamond", "hexagon", "pentagon"] as const;
export type BotShapeName = (typeof BOT_SHAPES)[number];
/** A design-space number in a saved look: finite and of a sane size. */
const LookNumber = z.number().finite().min(-10_000).max(10_000);
/** An ID in a saved look (a body, colour, material, face, accessory or anchor). */
const LookId = z.string().min(1).max(64);
/**
 * A Supervisor's look: exactly the appearance JSON the supervisor character package saves. Only its
 * shape is checked here (types and sizes); whether its IDs exist is the client's to decide with the
 * package, so a daemon never needs the package and keeps looks made by newer clients.
 */
export const BotAppearanceSchema = z.strictObject({
  schemaVersion: z.number().int().min(1).max(1000),
  body: LookId,
  palette: LookId,
  material: LookId,
  face: LookId,
  accessories: z
    .array(
      z.strictObject({
        id: LookId,
        anchor: LookId.optional(),
        placement: z
          .strictObject({
            x: LookNumber,
            y: LookNumber,
            rotation: LookNumber,
            scale: LookNumber,
          })
          .partial()
          .optional(),
      }),
    )
    .max(16)
    .readonly(),
});
export type BotAppearance = z.infer<typeof BotAppearanceSchema>;
/** The Supervisor's name, once the person has given it one. */
export const SupervisorNameSchema = z.string().trim().min(1).max(60);
export const SupervisorBotSchema = WorkspaceProjectSchema.extend({
  /** Absent when the person gave none. */
  role: z.string().trim().min(1).max(200).optional(),
  /**
   * Its avatar's shape, saved when it was made so that deleting another bot never changes it.
   * Absent from bots saved before shapes were kept: they take the shape for their place in the list.
   */
  shape: z.enum(BOT_SHAPES).optional(),
});

/** The shape a new bot takes: the one after the newest bot's, so the order carries on past a delete. */
export function nextBotShape(bots: readonly Pick<SupervisorBot, "shape">[]): BotShapeName {
  const last = bots.length ? botShapeAt(bots, bots.length - 1) : null;
  return last
    ? (BOT_SHAPES[(BOT_SHAPES.indexOf(last) + 1) % BOT_SHAPES.length] ?? "square")
    : "square";
}
/** A listed bot's shape: the saved one, or for an older bot the shape for its place in the list. */
export function botShapeAt(
  bots: readonly Pick<SupervisorBot, "shape">[],
  index: number,
): BotShapeName {
  return bots[index]?.shape ?? BOT_SHAPES[index % BOT_SHAPES.length] ?? "square";
}
export type SupervisorBot = z.infer<typeof SupervisorBotSchema>;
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
  /** Bots after the original Supervisor, oldest first. Absent until one is created. */
  bots: z.array(SupervisorBotSchema).max(16).optional(),
  /**
   * The original Supervisor's character look, once the person has saved one (see
   * `SUPERVISOR_LOOK_CAPABILITY`). Absent until then, and from daemons that do not keep it; clients
   * then draw the default look. A saved look this schema cannot read is dropped rather than failing
   * the workspace.
   */
  supervisorAppearance: BotAppearanceSchema.optional().catch(undefined),
  /**
   * The name the person gave the original Supervisor, saved with its look. Absent until then, and
   * from daemons that do not keep it: clients then call it "Supervisor".
   */
  supervisorName: SupervisorNameSchema.optional().catch(undefined),
  /** Newest first. Absent from daemons without the "project-close" capability. */
  closedProjects: z.array(ClosedProjectSchema).max(64).optional(),
  selection: z.object({ projectId: Id, tabId: Id.nullable() }).nullable(),
});
export type WorkspaceSnapshot = z.infer<typeof WorkspaceSnapshotSchema>;

/** Session plumbing includes the Supervisor; workspace lists and project tools deliberately do not. */
export function sessionProjects(workspace: WorkspaceSnapshot): WorkspaceProject[] {
  return [...workspace.projects, ...supervisorProjects(workspace)];
}
/** Every Supervisor's private container: the original first, then each bot. */
export function supervisorProjects(workspace: WorkspaceSnapshot): WorkspaceProject[] {
  return [...(workspace.supervisor ? [workspace.supervisor] : []), ...(workspace.bots ?? [])];
}
export function isSupervisorProject(
  workspace: WorkspaceSnapshot,
  projectId: string | null | undefined,
): boolean {
  return !!projectId && supervisorProjects(workspace).some((project) => project.id === projectId);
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
  z.object({
    kind: z.literal("tab.create"),
    terminalProfileId: TerminalProfileIdSchema.optional(),
    sourcePaneId: Id.optional(),
    ...ProjectTarget,
    tabId: Id,
    paneId: Id,
    name: Name,
    profile: PaneProfileSchema,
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
