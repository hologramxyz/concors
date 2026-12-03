import { z } from "zod";

import { OrganizationSchema } from "./schemas.ts";

/*
 * Teams and sharing on the control plane (concors-server `modules/organizations` and
 * `modules/shares`): members and invitations of a team, and what a machine's owner or a workspace
 * Admin shares with whom. The machine enforces it: grants reach it in machine tokens.
 */

/** Watch, Steer or Admin: what the machine lets the person do (see the app's docs/sharing.md). */
export const ShareRoleSchema = z.enum(["watch", "steer", "admin"]);
export type ShareRole = z.infer<typeof ShareRoleSchema>;

/** A grant as machine tokens carry it: workspace, session or file path, and role. */
export const AccessGrantSchema = z.object({
  p: z.string(),
  s: z.string().optional(),
  f: z.string().optional(),
  r: ShareRoleSchema,
});

export const CreatedTeamSchema = z.object({ organization: OrganizationSchema });

export const OrganizationMemberSchema = z.object({
  id: z.string(),
  userId: z.string(),
  role: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  createdAt: z.string(),
});
export type OrganizationMember = z.infer<typeof OrganizationMemberSchema>;

export const InvitationSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  email: z.string(),
  role: z.string().nullable(),
  status: z.string(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type Invitation = z.infer<typeof InvitationSchema>;

export const MyInvitationSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  organizationName: z.string(),
  role: z.string().nullable(),
  inviterName: z.string(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type MyInvitation = z.infer<typeof MyInvitationSchema>;

export const ShareResourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("workspace"), projectId: z.string() }),
  z.object({ kind: z.literal("session"), projectId: z.string(), sessionId: z.string() }),
  z.object({ kind: z.literal("file"), projectId: z.string(), path: z.string() }),
]);
export type ShareResource = z.infer<typeof ShareResourceSchema>;

export type ShareGrantee =
  | { kind: "user"; userId: string }
  | { kind: "email"; email: string }
  | { kind: "organization" }
  /** Everyone in a channel of the team, while they are in it (docs/channels.md). */
  | { kind: "channel"; conversationId: string };

export const ShareSchema = z.object({
  id: z.string(),
  organizationId: z.string(),
  machineId: z.string(),
  resource: z.object({
    kind: z.enum(["workspace", "session", "file"]),
    projectId: z.string(),
    sessionId: z.string().nullish(),
    path: z.string().nullish(),
    /** The names kept with the share (absent from older control planes and older shares). */
    workspaceName: z.string().nullish(),
    sessionName: z.string().nullish(),
  }),
  grantee: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("user"),
      userId: z.string(),
      name: z.string(),
      email: z.string(),
      image: z.string().nullable(),
    }),
    z.object({ kind: z.literal("email"), email: z.string() }),
    z.object({ kind: z.literal("organization"), organizationId: z.string(), name: z.string() }),
    z.object({ kind: z.literal("channel"), conversationId: z.string(), name: z.string() }),
  ]),
  role: ShareRoleSchema,
  createdBy: z.object({ userId: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Share = z.infer<typeof ShareSchema>;

export const SharedMachineSchema = z.object({
  machine: z.object({
    id: z.string(),
    name: z.string(),
    icon: z.string().nullable(),
    hostname: z.string().nullable(),
    connection: z.string(),
    status: z.string(),
    organizationId: z.string(),
  }),
  owner: z.object({ userId: z.string().nullable(), name: z.string() }),
  grants: z.array(AccessGrantSchema),
  /**
   * Names of the shared workspaces and chats, kept with the shares, so they show while the machine
   * is off. Empty from older control planes, and for shares made before names were kept.
   */
  names: z
    .object({
      workspaces: z.array(z.object({ projectId: z.string(), name: z.string() })),
      chats: z.array(z.object({ projectId: z.string(), sessionId: z.string(), name: z.string() })),
    })
    .default({ workspaces: [], chats: [] }),
});
export type SharedMachine = z.infer<typeof SharedMachineSchema>;

/**
 * A chat's watch link (the app's docs/watch-links.md): a read-only link to one chat for people in
 * the team, off until its owner or an Admin turns it on, and gone for good once turned off.
 */
export const WatchLinkSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  organizationId: z.string(),
  machineId: z.string(),
  projectId: z.string(),
  sessionId: z.string(),
  /** The address to send, on the web app (`…/watch/<id>`). */
  url: z.string(),
  createdBy: z.object({ userId: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  /** When it stops working by itself, if ever. */
  expiresAt: z.string().nullable(),
});
export type WatchLink = z.infer<typeof WatchLinkSchema>;

/** What opening a watch link gives a team member: a short machine token and what it is for. */
export const WatchLinkAccessSchema = z.object({
  token: z.string().min(1),
  link: z.object({
    id: z.string(),
    projectId: z.string(),
    sessionId: z.string(),
    /** Who owns the machine the chat runs on. */
    ownerName: z.string(),
  }),
  machine: SharedMachineSchema.shape.machine,
});
export type WatchLinkAccess = z.infer<typeof WatchLinkAccessSchema>;

export const MemberListSchema = z.object({ members: z.array(OrganizationMemberSchema) });
export const InvitationResponseSchema = z.object({ invitation: InvitationSchema });
export const InvitationListSchema = z.object({ invitations: z.array(InvitationSchema) });
export const MyInvitationListSchema = z.object({ invitations: z.array(MyInvitationSchema) });
export const ShareResponseSchema = z.object({ share: ShareSchema });
export const ShareListSchema = z.object({ shares: z.array(ShareSchema) });
export const SharedMachineListSchema = z.object({ machines: z.array(SharedMachineSchema) });
export const WatchLinkListSchema = z.object({ links: z.array(WatchLinkSchema) });
export const WatchLinkResponseSchema = z.object({ link: WatchLinkSchema });
export const AnsweredInvitationSchema = z.object({ organizationId: z.string() });
