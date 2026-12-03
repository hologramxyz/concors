import { z } from "zod";
import {
  MachineSchema,
  MachineIconSchema,
  MeSchema,
  MobileCapabilitiesSchema,
  OrganizationSchema,
} from "@concors/api-client";
import {
  ClientMessageSchema,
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
const dmBot = z.object({
  machineId: id,
  botId: id,
  name: z.string().min(1).max(80),
  color: z.string().max(32).nullish(),
});
const dmCard = z.object({
  machineId: id,
  projectId: id,
  sessionId: id,
  name: z.string().max(200),
  status: z.enum(["working", "needs_you", "done"]),
  filesChanged: z.number().int().min(0).max(100000),
});
/** Deliberately no generic fetch, token access, sign-in, or connection-ticket RPC. */
export const MobileApiCallSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("getMachineCatalog"), args: empty }),
  z.object({ method: z.literal("listMachines"), args: scoped }),
  /** Machines teammates shared with this person, for "Shared with you" (see docs/sharing.md). */
  z.object({ method: z.literal("listSharedWithMe"), args: empty }),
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
  // Direct messages (docs/direct-messages.md): the server lets only members read a conversation.
  z.object({ method: z.literal("listMembers"), args: z.tuple([id]) }),
  z.object({
    method: z.literal("listConversations"),
    args: z.tuple([id, z.number().int().min(0).optional()]),
  }),
  z.object({
    method: z.literal("startConversation"),
    args: z.tuple([
      z.object({
        organizationId: id,
        people: z.array(id).max(32),
        bots: z.array(dmBot).max(32).optional(),
        title: z.string().max(80).nullish(),
      }),
    ]),
  }),
  z.object({ method: z.literal("getConversation"), args: z.tuple([id]) }),
  z.object({
    method: z.literal("listMessages"),
    args: z.tuple([
      id,
      z
        .object({
          before: z.number().int().min(0).optional(),
          after: z.number().int().min(0).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .optional(),
    ]),
  }),
  z.object({
    method: z.literal("postMessage"),
    args: z.tuple([
      id,
      z.object({
        body: z.string().max(8000),
        mentions: z.array(id).max(32).optional(),
        cards: z.array(dmCard).max(5).optional(),
      }),
    ]),
  }),
  z.object({
    method: z.literal("markConversationRead"),
    args: z.tuple([id, z.number().int().min(0)]),
  }),
  z.object({ method: z.literal("leaveConversation"), args: z.tuple([id]) }),
  z.object({
    method: z.literal("addConversationMembers"),
    args: z.tuple([
      id,
      z.object({ people: z.array(id).max(32).optional(), bots: z.array(dmBot).max(32).optional() }),
    ]),
  }),
  z.object({ method: z.literal("removeConversationMember"), args: z.tuple([id, id]) }),
  // Channels (docs/channels.md): private ones answer only their members.
  z.object({
    method: z.literal("listChannels"),
    args: z.tuple([id, z.number().int().min(0).optional()]),
  }),
  z.object({ method: z.literal("browseChannels"), args: z.tuple([id]) }),
  z.object({
    method: z.literal("createChannel"),
    args: z.tuple([
      z.object({
        organizationId: id,
        name: z.string().min(1).max(80),
        topic: z.string().max(250).nullish(),
        private: z.boolean().optional(),
        people: z.array(id).max(64).optional(),
        bots: z.array(dmBot).max(32).optional(),
      }),
    ]),
  }),
  z.object({ method: z.literal("getChannel"), args: z.tuple([id]) }),
  z.object({ method: z.literal("joinChannel"), args: z.tuple([id]) }),
  z.object({ method: z.literal("leaveChannel"), args: z.tuple([id]) }),
  z.object({
    method: z.literal("inviteToChannel"),
    args: z.tuple([
      id,
      z.object({ people: z.array(id).max(64).optional(), bots: z.array(dmBot).max(32).optional() }),
    ]),
  }),
  z.object({
    method: z.literal("listChannelMessages"),
    args: z.tuple([
      id,
      z
        .object({
          before: z.number().int().min(0).optional(),
          after: z.number().int().min(0).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .optional(),
    ]),
  }),
  z.object({
    method: z.literal("postChannelMessage"),
    args: z.tuple([
      id,
      z.object({
        body: z.string().max(8000),
        mentions: z.array(id).max(32).optional(),
        cards: z.array(dmCard).max(5).optional(),
        threadId: id.optional(),
      }),
    ]),
  }),
  z.object({ method: z.literal("getChannelThread"), args: z.tuple([id, id]) }),
  z.object({
    method: z.literal("reactToChannelMessage"),
    args: z.tuple([id, id, z.object({ emoji: z.string().min(1).max(32), on: z.boolean() })]),
  }),
  z.object({
    method: z.literal("markChannelRead"),
    args: z.tuple([id, z.number().int().min(0)]),
  }),
  z.object({
    method: z.literal("setChannelAlerts"),
    args: z.tuple([id, z.enum(["mentions", "all", "off"])]),
  }),
  z.object({ method: z.literal("channelFiles"), args: z.tuple([id]) }),
  /**
   * A chat started from a channel, shared with that channel's members. Only that: other sharing
   * stays on the desktop app.
   */
  z.object({
    method: z.literal("share"),
    args: z.tuple([
      id,
      z.object({
        organizationId: id.optional(),
        resource: z.object({ kind: z.literal("session"), projectId: id, sessionId: id }),
        grantee: z.object({ kind: z.literal("channel"), conversationId: id }),
        role: z.enum(["watch", "steer"]),
        workspaceName: z.string().max(200).optional(),
        sessionName: z.string().max(200).optional(),
      }),
    ]),
  }),
]);
export type MobileApiCall = z.infer<typeof MobileApiCallSchema>;
export const MobileTargetSchema = z.object({
  view: z.enum(["supervisor", "workspaces"]).optional(),
  machineId: id.optional(),
  projectId: id.optional(),
  tabId: id.optional(),
  paneId: id.optional(),
  sessionId: id.optional(),
  /** A direct message conversation (a push about a new message), in its team. */
  organizationId: id.optional(),
  conversationId: id.optional(),
  /** A channel (a push about a message there that alerts the person), in its team. */
  channelId: id.optional(),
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
});
export type MobilePreferences = z.infer<typeof MobilePreferencesSchema>;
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
  machineId: id.nullable(),
  connectionId: id.nullable(),
  phase: z.enum(["idle", "connecting", "ready", "reconnecting", "paused", "error"]),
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
  target: MobileTargetSchema,
  /** The tab last opened on this phone on the current machine, reopened at launch. */
  lastTarget: MobileTargetSchema.nullable().optional(),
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
  z.object({ kind: z.literal("report-content") }),
  z.object({ kind: z.literal("sign-out") }),
  z.object({ kind: z.literal("open-profile") }),
  z.object({ kind: z.literal("switch-organization"), organizationId: id }),
  z.object({ kind: z.literal("push"), enabled: z.boolean() }),
  z.object({
    kind: z.literal("delete-account"),
  }),
  z.object({ kind: z.literal("open-url"), url: z.string().max(4096) }),
  z.object({ kind: z.literal("open-preview"), preview: ProcessPreviewSchema }),
  z.object({ kind: z.literal("clipboard"), text: z.string().max(1_000_000) }),
  /**
   * The phone's clipboard image, as a PNG data URL or null, and whether there is one. The web
   * view's own paste carries no image on iOS or Android, so the app reads it natively.
   */
  z.object({ kind: z.literal("clipboard-image") }),
  z.object({ kind: z.literal("clipboard-has-image") }),
  z.object({ kind: z.literal("preferences"), preferences: MobilePreferencesSchema }),
  z.object({ kind: z.literal("remember-target"), target: MobileTargetSchema }),
  z.object({ kind: z.literal("file-guard"), active: z.boolean() }),
  z.object({ kind: z.literal("dismiss-keyboard") }),
]);
export type MobileAction = z.infer<typeof MobileActionSchema>;
export const MobileRendererMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({
    type: z.literal("native-surfaces"),
    scope: id,
    connectionId: id.nullable(),
    surfaces: z.array(NativeSurfaceSchema).max(8),
    viewport: z.object({
      width: z.number().positive().max(10000),
      height: z.number().positive().max(10000),
    }),
  }),
  z.object({ type: z.literal("protocol"), connectionId: id, message: ClientMessageSchema }),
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
  z.object({
    type: z.literal("native-event"),
    scope: id,
    connectionId: id.nullable(),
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
    if (typeof raw === "string" && raw.length > 5_000_000) return null;
    const parsed = MobileRendererMessageSchema.safeParse(
      typeof raw === "string" ? JSON.parse(raw) : raw,
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
import { ShortcutOverridesSchema } from "./shortcuts.ts";
