import type { Share } from "@concors/api-client";
import {
  roleAtLeast,
  sessionRole,
  workspaceRole,
  type AccessStateMessage,
  type AgentInfo,
  type ShareRole,
} from "@concors/protocol";

/*
 * Who can see one chat, for its pane header (docs/sharing.md, "Two levels"). A chat is seen
 * through its workspace's shares and through its own, so each pane of a desk says who reaches
 * that chat, with which role, and why. It only reads what this device was already told: the
 * control plane's shares where this person may list them, else the people the machine reported
 * (`access.state`). It decides nothing; the machine enforces every grant (access/policy.ts).
 */

export type ChatAccessRole = ShareRole | "owner";

export interface ChatAccessPerson {
  /** A user id, an invited email, or `team` for everyone in the team. */
  key: string;
  name: string;
  role: ChatAccessRole;
  /** Where it comes from: owning the machine, the whole workspace, or this chat's own share. */
  via: "owner" | "workspace" | "chat";
  kind: "person" | "invited" | "team";
}

export type ChatAccess = { kind: "only-me" } | { kind: "shared"; people: ChatAccessPerson[] };

const RANK: Record<ChatAccessRole, number> = { watch: 1, steer: 2, admin: 3, owner: 4 };

/**
 * Null for chats that are never shared (Supervisor, bots, a bot's direct-message answers): they
 * stay their owner's whatever the workspace's shares say.
 */
export function chatAccess(
  agent: Pick<AgentInfo, "id" | "projectId" | "onlyMe" | "botId" | "supervisor" | "dmThread">,
  { shares, access }: { shares: readonly Share[] | null; access: AccessStateMessage | null },
): ChatAccess | null {
  if (agent.supervisor || agent.botId || agent.dmThread) return null;
  if (agent.onlyMe) return { kind: "only-me" };
  const people = new Map<string, ChatAccessPerson>();
  const add = (person: ChatAccessPerson) => {
    const known = people.get(person.key);
    if (!known || RANK[person.role] > RANK[known.role]) people.set(person.key, person);
  };
  if (shares) {
    for (const share of shares) {
      const { resource, grantee } = share;
      if (resource.projectId !== agent.projectId) continue;
      if (
        resource.kind === "session"
          ? resource.sessionId !== agent.id
          : resource.kind !== "workspace"
      )
        continue;
      const via = resource.kind === "workspace" ? "workspace" : "chat";
      if (grantee.kind === "user")
        add({
          key: grantee.userId,
          name: grantee.name || grantee.email,
          role: share.role,
          via,
          kind: "person",
        });
      else if (grantee.kind === "email")
        add({ key: grantee.email, name: grantee.email, role: share.role, via, kind: "invited" });
      else
        add({
          key: "team",
          name: `Everyone at ${grantee.name}`,
          role: share.role,
          via,
          kind: "team",
        });
    }
  } else {
    for (const member of access?.members ?? []) {
      const role = sessionRole(member.grants, agent.projectId, agent.id);
      if (!role) continue;
      const whole = workspaceRole(member.grants, agent.projectId);
      add({
        key: member.person.id,
        name: member.person.name || "Teammate",
        role,
        via: whole && roleAtLeast(whole, role) ? "workspace" : "chat",
        kind: "person",
      });
    }
  }
  // Someone the machine was shared with is reached by its owner too.
  if (access && !access.owner && access.machineOwner)
    add({
      key: access.machineOwner.id,
      name: access.machineOwner.name || "Owner",
      role: "owner",
      via: "owner",
      kind: "person",
    });
  if (access) people.delete(access.you.id);
  return {
    kind: "shared",
    people: [...people.values()].sort(
      (a, b) =>
        RANK[b.role] - RANK[a.role] ||
        Number(b.via === "chat") - Number(a.via === "chat") ||
        a.name.localeCompare(b.name),
    ),
  };
}

const VERBS: Record<ShareRole, string> = { watch: "watch", steer: "steer", admin: "manage" };

/** "Simone can steer this chat", "Dashk can watch all of Concors site", "Tong owns this machine". */
export function accessLine(person: ChatAccessPerson, workspace: string): string {
  if (person.role === "owner") return `${person.name} owns this machine`;
  const who = person.kind === "invited" ? `${person.name}, invited,` : person.name;
  const what = person.via === "workspace" ? `all of ${workspace}` : "this chat";
  return `${who} can ${VERBS[person.role]} ${what}`;
}

/** What the header says, for screen readers and the tooltip's first line. */
export function accessSummary(access: ChatAccess, workspace: string): string {
  if (access.kind === "only-me") return "Only you can see this chat";
  if (!access.people.length) return "Only you can see this chat for now";
  return `Who can see this chat: ${access.people.map((person) => accessLine(person, workspace)).join(", ")}`;
}
