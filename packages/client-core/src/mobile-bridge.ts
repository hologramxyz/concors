import { z } from "zod";
import {
  TASK_ACTIVITIES,
  teamAutomationCommandSchema,
  teamCommandSchema,
  botSetupInputSchema,
  chatSnapshot,
  shareAccess,
  MachineSchema,
  MachineIconSchema,
  MeSchema,
  MobileCapabilitiesSchema,
  OrganizationSchema,
} from "@concors/api-client";
import {
  AgentInfoSchema,
  WorkspaceSnapshotSchema,
  WorkspacePullRequestsSchema,
  ClientMessageSchema,
  KanbanInputSchema,
  DaemonMessageSchema,
  ProcessPreviewSchema,
  ThemeSelectionSchema,
} from "@concors/protocol";
import { NativeSurfaceSchema, NativeSurfaceEventSchema } from "./native-surfaces.ts";

const id = z.string().min(1).max(200);
const scope = z.object({ organizationId: id.optional() });
const scoped = z.tuple([scope.optional()]);
const empty = z.tuple([]);
const page = z.number().int().positive().max(10000);
/** The longest page of a preview a link may name; a longer one is refused where it is tapped. */
export const PREVIEW_PATH_MAX = 2048;

/** Deliberately no generic fetch, token access, sign-in, or connection-ticket RPC. */
export const MobileApiCallSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("teamHome"), args: empty }),
  z.object({ method: z.literal("ensurePersonalSpace"), args: empty }),
  z.object({ method: z.literal("createTeam"), args: z.tuple([z.string().min(1).max(80)]) }),
  z.object({ method: z.literal("joinTeam"), args: z.tuple([z.uuid()]) }),
  z.object({ method: z.literal("teamView"), args: z.tuple([z.uuid()]) }),
  z.object({ method: z.literal("teamCommand"), args: z.tuple([z.uuid(), teamCommandSchema]) }),
  // Connecting your own bot from a copied prompt: start the one-time link, watch it, retire it.
  z.object({ method: z.literal("createBotSetup"), args: z.tuple([z.uuid(), botSetupInputSchema]) }),
  z.object({ method: z.literal("botSetup"), args: z.tuple([z.uuid(), id]) }),
  z.object({ method: z.literal("cancelBotSetup"), args: z.tuple([z.uuid(), id]) }),
  // Reply setup for a connected bot: the copied prompt, and the key made by hand as its backup.
  z.object({ method: z.literal("createBotReplySetup"), args: z.tuple([z.uuid(), z.uuid()]) }),
  z.object({ method: z.literal("teamKanban"), args: z.tuple([z.uuid(), KanbanInputSchema]) }),
  /**
   * Creates or replaces one connected bot's reply key. The result is that bot's MCP credential,
   * shown once in its settings, as on desktop. It is never an account or machine credential.
   */
  z.object({ method: z.literal("issueBotReplyKey"), args: z.tuple([z.uuid(), z.uuid()]) }),
  z.object({ method: z.literal("devinSessions"), args: z.tuple([z.uuid()]) }),
  z.object({ method: z.literal("grokTasks"), args: z.tuple([z.uuid()]) }),
  // Read only: the task cards in a bot's chat.
  z.object({ method: z.literal("botJobs"), args: z.tuple([z.uuid()]) }),
  z.object({ method: z.literal("botTasks"), args: z.tuple([z.uuid()]) }),
  z.object({ method: z.literal("teamAutomations"), args: z.tuple([z.uuid(), z.uuid()]) }),
  z.object({
    method: z.literal("changeTeamAutomation"),
    args: z.tuple([z.uuid(), z.uuid(), teamAutomationCommandSchema]),
  }),
  z.object({
    method: z.literal("teamRoom"),
    args: z.tuple([z.uuid(), z.uuid(), z.uuid().nullish()]),
  }),
  z.object({
    method: z.literal("sendTeamMessage"),
    args: z.tuple([
      z.uuid(),
      z.uuid(),
      z.object({
        id: z.uuid(),
        text: z.string().min(1).max(4000),
        binding: z.object({ machine: id, daemonId: z.uuid() }).nullable(),
        threadId: z.uuid().nullish(),
        // The server refuses a message to a connected bot that does not name its provider.
        external: z.enum(["devin", "grok-bot"]).optional(),
        // It answers a question the task's chat already has, so its bot does not answer it again.
        answer: z.boolean().optional(),
      }),
    ]),
  }),
  z.object({
    method: z.literal("teamAction"),
    args: z.tuple([
      z.uuid(),
      id,
      z.uuid(),
      z.enum(["claimed", "manual", "done", "failed"]),
      // What a read returned. A missing argument crosses the WebView as JSON null.
      z.string().max(20000).nullish(),
      // The chat a bot job's first step started. Without it the server never binds the chat to
      // the job, and the step's result is refused.
      z.uuid().optional(),
    ]),
  }),
  // Handing a chat to a bot, as the owner of a task does. The phone already runs a bot's steps on
  // the machine it is connected to; these start, list and steer the job those steps belong to.
  z.object({ method: z.literal("hostJobs"), args: empty }),
  z.object({ method: z.literal("hostShares"), args: empty }),
  // Sharing a chat, as desktop does it: one call names a channel, a person or a bot and what
  // they may do. The phone also shows chats shared with it and lets a person with steer
  // access write into one. The chat's text reaches the server only through the snapshot.
  z.object({ method: z.literal("chatShares"), args: z.tuple([z.uuid()]) }),
  z.object({
    method: z.literal("shareChat"),
    args: z.tuple([
      z.uuid(),
      z.strictObject({
        id: z.uuid(),
        roomId: z.uuid().optional(),
        userId: id.max(128).optional(),
        botId: z.uuid().optional(),
        access: shareAccess.optional(),
        machineId: z.string().min(1).max(128),
        projectId: z.uuid(),
        sessionId: z.uuid(),
        title: z.string().min(1).max(180),
        projectName: z.string().min(1).max(128),
        repository: z.string().max(200).optional(),
        provider: z.string().min(1).max(64).optional(),
        note: z.string().max(4000).optional(),
        threadId: z.uuid().optional(),
        actionId: z.uuid().optional(),
      }),
    ]),
  }),
  z.object({ method: z.literal("stopChatShare"), args: z.tuple([z.uuid(), z.uuid()]) }),
  z.object({
    method: z.literal("saveChatShare"),
    args: z.tuple([z.uuid(), z.uuid(), z.boolean()]),
  }),
  z.object({
    method: z.literal("setShareAccess"),
    args: z.tuple([z.uuid(), z.uuid(), shareAccess]),
  }),
  z.object({
    method: z.literal("steerChat"),
    args: z.tuple([
      z.uuid(),
      z.uuid(),
      z.strictObject({ id: z.uuid(), text: z.string().min(1).max(8000) }),
    ]),
  }),
  z.object({ method: z.literal("watchChat"), args: z.tuple([z.uuid(), z.uuid()]) }),
  z.object({
    method: z.literal("publishChatSnapshot"),
    args: z.tuple([
      z.uuid(),
      z.uuid(),
      chatSnapshot.extend({
        machineId: z.string().min(1).max(128),
        projectId: z.uuid(),
        sessionId: z.uuid(),
        // As many as the host keeps: fewer here refused every snapshot after a long exchange.
        steered: z.array(z.uuid()).max(100).optional(),
      }),
    ]),
  }),
  z.object({
    method: z.literal("assignSession"),
    args: z.tuple([
      z.uuid(),
      z.strictObject({
        id: z.uuid(),
        botId: z.uuid(),
        sessionId: z.uuid(),
        machineId: z.string().min(1).max(128),
        projectId: z.uuid(),
        provider: z
          .string()
          .max(100)
          .regex(/^[a-z][a-z0-9_-]*$/),
        goal: z.string().min(1).max(1200),
        doneWhen: z.string().min(1).max(600),
        autoContinue: z.boolean(),
        maxSteps: z.number().int().min(1).max(4),
      }),
    ]),
  }),
  z.object({
    method: z.literal("updateBotJob"),
    args: z.tuple([
      z.uuid(),
      z.uuid(),
      z.union([
        z.strictObject({ kind: z.enum(["pause", "resume", "stop", "done"]) }),
        z.strictObject({ kind: z.literal("edit"), doneWhen: z.string().min(1).max(600) }),
        z.strictObject({ kind: z.literal("edit"), goal: z.string().min(1).max(1200) }),
      ]),
    ]),
  }),
  // The result of a coding turn this phone ran for a bot's step. Without it the bot never hears
  // that the turn ended and its follow-ups stall.
  z.object({
    method: z.literal("teamSessionCompletion"),
    args: z.tuple([
      z.uuid(),
      z.strictObject({
        machine: id,
        project: z.uuid(),
        sessionId: z.uuid(),
        status: z.enum(["done", "failed", "interrupted"]),
        result: z.string().max(7000).optional(),
      }),
    ]),
  }),
  // A bot task's own controls, and what its chat on this phone's machine is doing.
  z.object({
    method: z.literal("updateTeamTask"),
    args: z.tuple([
      z.uuid(),
      z.uuid(),
      z.discriminatedUnion("kind", [
        z.object({ kind: z.enum(["pause", "resume", "stop", "done"]) }),
        z.object({ kind: z.literal("edit"), doneWhen: z.string().min(1).max(4000) }),
        z.object({
          kind: z.literal("retry"),
          binding: z.object({ machine: id, daemonId: z.uuid() }).nullable(),
        }),
      ]),
    ]),
  }),
  z.object({
    method: z.literal("teamActionProgress"),
    args: z.tuple([
      z.uuid(),
      z.object({
        machine: id,
        project: z.uuid(),
        sessionId: z.uuid(),
        state: z.enum(["working", "needs_input"]),
        waiting: z.enum(["question", "approval"]).optional(),
        activity: z.enum(TASK_ACTIVITIES).optional(),
        step: z
          .object({ now: z.number().int().positive(), total: z.number().int().positive() })
          .optional(),
      }),
    ]),
  }),
  z.object({ method: z.literal("getMachineCatalog"), args: empty }),
  z.object({ method: z.literal("listMachines"), args: scoped }),
  z.object({ method: z.literal("getMachine"), args: z.tuple([id]) }),
  z.object({
    method: z.literal("renameMachine"),
    args: z.tuple([id, z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/)]),
  }),
  z.object({ method: z.literal("updateMachineIcon"), args: z.tuple([id, MachineIconSchema]) }),
  /** Installs a machine's pending daemon update now, as its owner can from the desktop app. */
  z.object({ method: z.literal("updateMachineDaemon"), args: z.tuple([id]) }),
  z.object({ method: z.literal("githubStatus"), args: empty }),
  z.object({ method: z.literal("connectGitHub"), args: empty }),
  z.object({ method: z.literal("disconnectGitHub"), args: empty }),
  z.object({ method: z.literal("githubAccounts"), args: z.tuple([page.optional()]) }),
  z.object({
    method: z.literal("githubRepositories"),
    args: z.tuple([z.number().int().positive().max(Number.MAX_SAFE_INTEGER), page.optional()]),
  }),
  z.object({
    method: z.literal("prepareGitHubMachine"),
    args: z.tuple([
      id,
      z
        .string()
        .max(300)
        .regex(/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/)
        .refine((value) => ![".", ".."].includes(value.split("/")[1] ?? "")),
    ]),
  }),
  z.object({
    method: z.literal("createMachine"),
    args: z.tuple([scope.extend({ name: z.string().min(1).max(63), region: id, size: id })]),
  }),
  z.object({ method: z.literal("cancelMachine"), args: z.tuple([id]) }),
  z.object({ method: z.literal("resumeMachine"), args: z.tuple([id]) }),
  z.object({ method: z.literal("getMachineCosts"), args: scoped }),
  z.object({ method: z.literal("listSshKeys"), args: scoped }),
  z.object({
    method: z.literal("addSshKey"),
    args: z.tuple([
      scope.extend({ name: z.string().min(1).max(200), publicKey: z.string().min(1).max(16384) }),
    ]),
  }),
  z.object({ method: z.literal("removeSshKey"), args: z.tuple([id]) }),
  z.object({ method: z.literal("getBillingStatus"), args: scoped }),
  z.object({ method: z.literal("createBillingSetupUrl"), args: scoped }),
  z.object({ method: z.literal("createBillingPortalUrl"), args: scoped }),
  z.object({ method: z.literal("listInvoices"), args: scoped }),
]);
export type MobileApiCall = z.infer<typeof MobileApiCallSchema>;
export const MobileTargetSchema = z.object({
  view: z.enum(["supervisor", "workspaces"]).optional(),
  machineId: id.optional(),
  projectId: id.optional(),
  tabId: id.optional(),
  paneId: id.optional(),
  sessionId: id.optional(),
});
export type MobileTarget = z.infer<typeof MobileTargetSchema>;
export const MobilePreferencesSchema = z.object({
  theme: z.enum(["system", "light", "dark"]),
  colorTheme: ThemeSelectionSchema.optional(),
  corners: z.enum(["square", "subtle", "rounded"]),
  sound: z.boolean().default(false),
  shortcuts: ShortcutOverridesSchema.optional(),
  /** Kept by the native host because the offline renderer has no localStorage. */
  followUps: z.enum(["steer", "queue"]).optional(),
  /**
   * Workspaces folded in the sidebar, as desktop keeps them in localStorage, which the phone's
   * webview does not have. Preferences saved before it existed load with none folded.
   */
  collapsedWorkspaces: z.array(id).max(200).default([]),
  /**
   * Which panes an unfolded phone shows side by side in each project, left to right, and the ones
   * the person put there themselves. Only this device's: desktop's layout is its own.
   */
  paneSides: z
    .record(id, z.object({ shown: z.array(id).max(8), placed: z.array(id).max(8).default([]) }))
    .optional(),
});
export type MobilePreferences = z.infer<typeof MobilePreferencesSchema>;
/**
 * One chat's unsent draft as the renderer serialises it, by the renderer's own storage key. The
 * host keeps it as opaque text: only the renderer reads what is inside.
 */
export const MobileDraftKeySchema = z.string().min(1).max(500);
export const MobileDraftValueSchema = z
  .string()
  .min(1)
  .max(64 * 1024);
export const MobileStateSchema = z.object({
  scope: id,
  me: MeSchema.nullable(),
  /** Display-only profile verified by preview sign-in; never grants machine/cloud API access. */
  profile: z
    .object({
      name: z.string().max(500),
      email: z.string().max(500),
      image: z.string().max(2048).nullable().default(null),
    })
    .nullable()
    .optional(),
  direct: z.boolean().default(false),
  organizations: z.array(OrganizationSchema),
  machines: z.array(MachineSchema),
  // Background sessions supply the navigation index only. The native host
  // grants one interactive relay, including its per-machine consent checks.
  inventory: z
    .array(
      z.object({
        machineId: id,
        workspace: WorkspaceSnapshotSchema,
        agents: z.array(AgentInfoSchema),
        previews: z
          .array(z.object({ name: z.string(), port: z.number().int(), projectId: id.optional() }))
          .optional(),
        pulls: z
          .object({
            viewer: z.string().nullable(),
            fetchedAt: z.number(),
            workspaces: z.array(WorkspacePullRequestsSchema),
          })
          .optional(),
      }),
    )
    .optional(),
  machineId: id.nullable(),
  connectionId: id.nullable(),
  phase: z.enum(["idle", "connecting", "ready", "reconnecting", "paused", "error"]),
  /** Back from the background on a quiet socket that has yet to answer: ready, but unproven. */
  verifying: z.boolean().optional(),
  waitingForMachine: z.boolean().optional(),
  message: z.string().nullable(),
  capabilities: MobileCapabilitiesSchema,
  demo: z.boolean(),
  native: z.boolean(),
  nativeChrome: z.boolean().optional(),
  safeArea: z
    .object({
      top: z.number().finite().min(0).max(200),
      bottom: z.number().finite().min(0).max(200),
      left: z.number().finite().min(0).max(200),
      right: z.number().finite().min(0).max(200),
    })
    .optional(),
  systemDark: z.boolean(),
  preferences: MobilePreferencesSchema,
  pushEnabled: z.boolean(),
  aiSharing: z.enum(["ask", "allowed", "blocked"]).optional(),
  teamSharing: z.boolean().optional(),
  target: MobileTargetSchema,
  /**
   * Unsent chat drafts kept by the host, because the renderer's frame has no localStorage to keep
   * them in like desktop does. Absent until the host has read them, and where it keeps none.
   */
  drafts: z.record(MobileDraftKeySchema, MobileDraftValueSchema).optional(),
  /** The tab last opened on this phone on the current machine, reopened at launch. */
  lastTarget: MobileTargetSchema.nullable().optional(),
  lastChatTarget: MobileTargetSchema.nullable().optional(),
  /** The tab last opened on this phone in each workspace of the current machine, by workspace. */
  lastWorkspaceTargets: z.record(z.string(), MobileTargetSchema).optional(),
  supportUrl: z.string(),
  privacyUrl: z.string(),
  apiUrl: z.string(),
  endpointLabel: z.string(),
  app: z
    .object({
      version: z.string().max(100),
      build: z.string().max(100).nullable(),
      personalTeam: z.boolean().optional(),
    })
    .optional(),
});
export type MobileState = z.infer<typeof MobileStateSchema>;
export const MobileActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("api"), call: MobileApiCallSchema }),
  z.object({ kind: z.literal("select-machine"), machineId: id }),
  z.object({ kind: z.literal("retry") }),
  z.object({ kind: z.literal("refresh") }),
  z.object({ kind: z.literal("ai-sharing"), action: z.enum(["withdraw", "review"]) }),
  z.object({ kind: z.literal("team-sharing"), action: z.enum(["withdraw", "review"]) }),
  z.object({ kind: z.literal("report-content") }),
  z.object({ kind: z.literal("sign-out") }),
  z.object({ kind: z.literal("open-profile") }),
  z.object({ kind: z.literal("switch-organization"), organizationId: id }),
  z.object({ kind: z.literal("push"), enabled: z.boolean() }),
  z.object({
    kind: z.literal("delete-account"),
  }),
  z.object({ kind: z.literal("open-url"), url: z.string().max(4096) }),
  z.object({
    kind: z.literal("attachment-part"),
    mode: z.enum(["save", "demo"]),
    name: z.string().min(1).max(1024),
    id: z.uuid(),
    offset: z.number().int().nonnegative(),
    data: z.string().max(512 * 1024),
    last: z.boolean(),
  }),
  z.object({
    kind: z.literal("open-preview"),
    preview: ProcessPreviewSchema,
    /** The page of the preview a link pointed at: a path and query only, never an address. */
    path: z
      .string()
      .max(PREVIEW_PATH_MAX)
      .regex(/^\/(?!\/)/)
      .optional(),
  }),
  z.object({ kind: z.literal("clipboard"), text: z.string().max(1_000_000) }),
  /**
   * The phone's clipboard image, as a PNG data URL or null, and whether there is one. The web
   * view's own paste carries no image on iOS or Android, so the app reads it natively.
   */
  z.object({ kind: z.literal("clipboard-image") }),
  z.object({ kind: z.literal("clipboard-has-image") }),
  z.object({ kind: z.literal("preferences"), preferences: MobilePreferencesSchema }),
  z.object({ kind: z.literal("remember-target"), target: MobileTargetSchema }),
  /** Saves one chat's unsent draft, or forgets it when there is nothing left to keep. */
  z.object({
    kind: z.literal("draft"),
    key: MobileDraftKeySchema,
    value: MobileDraftValueSchema.nullable(),
  }),
  z.object({ kind: z.literal("file-guard"), active: z.boolean() }),
  z.object({ kind: z.literal("dismiss-keyboard") }),
]);
export type MobileAction = z.infer<typeof MobileActionSchema>;
/** The longest message the host reads from the page, as sent. */
export const MAX_RENDERER_MESSAGE_CHARS = 5_000_000;
export const MobileRendererMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({
    type: z.literal("native-surfaces"),
    scope: id,
    // Controls belong to the machine on screen, not to one of its sockets: they stay, with the
    // keyboard, while the machine reconnects.
    machineId: id.nullable(),
    surfaces: z.array(NativeSurfaceSchema).max(8),
    viewport: z.object({
      width: z.number().positive().max(10000),
      height: z.number().positive().max(10000),
    }),
  }),
  z.object({ type: z.literal("protocol"), connectionId: id, message: ClientMessageSchema }),
  // An unsent message, kept by the host because the page has no storage and can be restarted.
  // A draft can carry files inline, so its only limit is the message's own.
  z.object({
    type: z.literal("draft"),
    scope: id,
    key: z.string().min(1).max(500),
    value: z.string().max(MAX_RENDERER_MESSAGE_CHARS).nullable(),
  }),
  z.object({
    type: z.literal("action"),
    scope: id,
    requestId: z.uuid(),
    action: MobileActionSchema,
  }),
]);
export type MobileRendererMessage = z.infer<typeof MobileRendererMessageSchema>;
export const MobileHostMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("state"), state: MobileStateSchema }),
  z.object({ type: z.literal("foreground"), scope: id }),
  // Sent before the first state, so a restarted page has its drafts when it first draws.
  z.object({ type: z.literal("drafts"), drafts: z.record(z.string(), z.string()) }),
  z.object({
    type: z.literal("native-event"),
    scope: id,
    machineId: id.nullable(),
    surfaceId: id,
    event: NativeSurfaceEventSchema,
  }),
  z.object({ type: z.literal("protocol"), connectionId: id, message: DaemonMessageSchema }),
  z.object({
    type: z.literal("result"),
    scope: id,
    requestId: z.uuid(),
    result: z.unknown().optional(),
    error: z
      .object({ message: z.string(), status: z.number().optional(), code: z.string().optional() })
      .optional(),
  }),
]);
export type MobileHostMessage = z.infer<typeof MobileHostMessageSchema>;

export function parseMobileRendererMessage(raw: unknown): MobileRendererMessage | null {
  try {
    if (typeof raw === "string" && raw.length > MAX_RENDERER_MESSAGE_CHARS) return null;
    const parsed = MobileRendererMessageSchema.safeParse(
      typeof raw === "string" ? JSON.parse(raw) : raw,
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
import { ShortcutOverridesSchema } from "./shortcuts.ts";

/**
 * A preview's address opened at `path`, the page a link named. A daemon that takes access out of
 * the address first (its login page) is told the page in the fragment instead.
 */
export function previewPageUrl(previewUrl: string, path: string, loginPath: string): string {
  const url = new URL(previewUrl);
  const target = new URL(path, "http://preview");
  if (url.pathname === loginPath) {
    const fragment = new URLSearchParams(url.hash.slice(1));
    fragment.set("path", target.pathname + target.search);
    url.hash = fragment.toString();
    return url.href;
  }
  url.pathname = target.pathname;
  url.search = target.search;
  return url.href;
}
