import { z } from "zod";
import type { AgentPending } from "./agents.ts";

/*
 * Sharing: who someone is to a machine, and what their role lets them do.
 *
 * The machine's owner connects with full access. Anyone else connects with a machine token that
 * lists their grants (minted by the control plane, see concors-server `modules/shares`): a
 * workspace, a session, or a single file, each with a role. The daemon enforces the roles on every
 * request and filters everything it sends (packages/daemon/src/access); clients use the same pure
 * helpers below only to show and hide controls. See docs/sharing.md.
 */

/** The daemon understands sharing: it sends `access.state`, and authors on messages and approvals. */
export const TEAM_ACCESS_CAPABILITY = "team-access-v1";

export const SHARE_ROLES = ["watch", "steer", "admin"] as const;
export const ShareRoleSchema = z.enum(SHARE_ROLES);
export type ShareRole = z.infer<typeof ShareRoleSchema>;

const ROLE_RANK: Record<ShareRole, number> = { watch: 1, steer: 2, admin: 3 };

export function roleAtLeast(role: ShareRole | null | undefined, minimum: ShareRole): boolean {
  return !!role && ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export function higherRole(a: ShareRole | null, b: ShareRole | null): ShareRole | null {
  if (!a) return b;
  if (!b) return a;
  return ROLE_RANK[a] >= ROLE_RANK[b] ? a : b;
}

/**
 * One grant, as machine tokens carry it: `p` workspace id, `s` session id or `f` file path (a path
 * from the workspace's folder; neither for the whole workspace), `r` role.
 */
export const AccessGrantSchema = z.object({
  p: z.string().uuid(),
  s: z.string().uuid().optional(),
  f: z.string().min(1).max(4096).optional(),
  r: ShareRoleSchema,
});
export type AccessGrant = z.infer<typeof AccessGrantSchema>;

/**
 * A person on this machine, as shown next to what they wrote or approved. `id` is their Concors
 * user id (`local` for the owner of a machine reached without an account), `owner` marks the
 * machine's owner.
 */
export const PersonSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().max(120),
  owner: z.literal(true).optional(),
});
export type Person = z.infer<typeof PersonSchema>;

/** The role grants give on a workspace as a whole (not counting session or file grants). */
export function workspaceRole(grants: readonly AccessGrant[], projectId: string): ShareRole | null {
  let role: ShareRole | null = null;
  for (const grant of grants)
    if (grant.p === projectId && !grant.s && !grant.f) role = higherRole(role, grant.r);
  return role;
}

/** The role on one session: its workspace's, or the session's own grant if higher. */
export function sessionRole(
  grants: readonly AccessGrant[],
  projectId: string,
  sessionId: string,
): ShareRole | null {
  let role = workspaceRole(grants, projectId);
  for (const grant of grants)
    if (grant.p === projectId && grant.s === sessionId) role = higherRole(role, grant.r);
  return role;
}

/** Paths compare without a leading `./`, so `./plan.md` and `plan.md` are the same file. */
export function normalizeWorkspacePath(path: string): string {
  return path.replace(/^(\.\/)+/, "");
}

/** The role on one file in a workspace: the workspace's, or the file's own grant if higher. */
export function fileRole(
  grants: readonly AccessGrant[],
  projectId: string,
  path: string,
): ShareRole | null {
  let role = workspaceRole(grants, projectId);
  const normalized = normalizeWorkspacePath(path);
  for (const grant of grants)
    if (grant.p === projectId && grant.f && normalizeWorkspacePath(grant.f) === normalized)
      role = higherRole(role, grant.r);
  return role;
}

/** The highest role held anywhere on the machine. */
export function anyRole(grants: readonly AccessGrant[]): ShareRole | null {
  return grants.reduce<ShareRole | null>((role, grant) => higherRole(role, grant.r), null);
}

/** Credentials files known by their exact name. */
const SECRET_NAMES = new Set([
  ".envrc",
  ".dev.vars",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".git-credentials",
  "credentials",
  "credentials.json",
  ".credentials.json",
  "auth.json",
  "secrets.json",
  "service-account.json",
  "kubeconfig",
]);
/** Example copies are meant to be read, and hold placeholders. */
const EXAMPLE = /\.example$/;

/**
 * Files that hold secrets: environment files, keys, credentials, infrastructure state and anything
 * in Git's own folder (its config can carry a token in a remote's address). Only Admins (and the
 * owner) read or write them; Watch and Steer never do, even inside a shared workspace.
 */
export function isSecretPath(path: string): boolean {
  const parts = normalizeWorkspacePath(path)
    .split(/[\\/]/)
    .map((part) => part.toLowerCase());
  const name = parts.at(-1) ?? "";
  const folders = parts.slice(0, -1);
  if (folders.includes(".git")) return true;
  if (EXAMPLE.test(name)) return false;
  if (SECRET_NAMES.has(name)) return true;
  if (name === ".env" || name.startsWith(".env.") || name.endsWith(".env")) return true;
  if (name.startsWith(".dev.vars.")) return true;
  if (/^secrets\.(?!md$|markdown$)/.test(name)) return true;
  if (/\.(pem|key|p12|pfx|keystore|jks|tfvars|tfvars\.json|kubeconfig)$/.test(name)) return true;
  if (/^terraform\.tfstate(\..+)?$/.test(name) || name.endsWith(".tfstate")) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)(_sk)?$/.test(name)) return true;
  const parent = folders.at(-1);
  if (parent === ".docker" && name === "config.json") return true;
  if (parent === ".kube" && name === "config") return true;
  return false;
}

/** Pages are Markdown and CSV files, which Steer may edit; other files need Admin. */
export function isPagePath(path: string): boolean {
  return /\.(md|markdown|csv)$/i.test(path);
}

/** What a role allows, in the words the share dialog shows. */
export const ROLE_DESCRIPTIONS: Record<ShareRole, { label: string; allows: string }> = {
  watch: { label: "Watch", allows: "See chats, live sessions, previews and pages, and comment" },
  steer: {
    label: "Steer",
    allows:
      "Also message agents, start sessions, edit pages and approve ordinary steps. Commands and secret files need an Admin",
  },
  admin: {
    label: "Admin",
    allows: "Also the terminal, files, settings and secrets, adding people, and approving commands",
  },
};

/**
 * The least role that may answer a pending request: Admin for a shell command or a secret file
 * (`adminOnly`), Steer for anything else. The machine's owner answers every one.
 */
export function answerRole(pending: Pick<AgentPending, "adminOnly"> | undefined): ShareRole {
  return pending?.adminOnly ? "admin" : "steer";
}

/** What a teammate who may not answer it reads in place of an approval's buttons. */
export function adminOnlyWaiting(pending: Pick<AgentPending, "adminOnly">): string | null {
  if (pending.adminOnly === "command") return "Waiting on an Admin to allow this command.";
  if (pending.adminOnly === "secret") return "Waiting on an Admin to allow this secret file.";
  return null;
}

/**
 * Sent to clients with `TEAM_ACCESS_CAPABILITY` after they subscribe, and again when it changes:
 * who they are on this machine, their grants (none for the owner, who has everything), the
 * machine's owner and who is connected now.
 */
export const AccessStateMessageSchema = z.object({
  type: z.literal("access.state"),
  you: PersonSchema,
  owner: z.boolean(),
  grants: z.array(AccessGrantSchema).max(200),
  machineOwner: PersonSchema.nullable(),
  present: z.array(PersonSchema).max(64),
  /**
   * Teammates this machine has let in, with their grants on what the recipient can see too, so a
   * chat can say who may answer its approvals. Only people who connected since the daemon started.
   */
  members: z
    .array(z.object({ person: PersonSchema, grants: z.array(AccessGrantSchema).max(200) }))
    .max(64)
    .optional(),
});
export type AccessStateMessage = z.infer<typeof AccessStateMessageSchema>;

/**
 * Who can answer a chat's approvals, as far as this connection knows: the machine's owner and
 * every teammate with Steer on the chat, or with Admin for one only an Admin may answer.
 */
export function approversOf(
  access: Pick<AccessStateMessage, "machineOwner" | "members"> | null,
  agent: { id: string; projectId: string },
  pending?: Pick<AgentPending, "adminOnly">,
): Person[] {
  const minimum = answerRole(pending);
  const people: Person[] = access?.machineOwner ? [access.machineOwner] : [];
  for (const member of access?.members ?? [])
    if (roleAtLeast(sessionRole(member.grants, agent.projectId, agent.id), minimum))
      people.push(member.person);
  return people;
}
