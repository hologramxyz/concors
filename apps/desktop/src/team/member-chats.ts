import {
  higherRole,
  workspaceRole,
  type AccessGrant,
  type AgentInfo,
  type ShareRole,
} from "@concors/protocol";

/*
 * What a teammate's panel lists (docs/sharing.md, "Member panel"): their chats that this person
 * may see, running first, then the latest few. It only ever sorts the chats the machine already
 * sent, and the machine sends a person only what their grants allow, so the panel can never show
 * a chat outside them.
 */

const RUNNING = new Set<AgentInfo["status"]>(["starting", "working", "needs_input"]);
/** How many finished chats the panel lists after the running ones. */
export const RECENT_CHATS = 6;

export interface MemberChats {
  running: AgentInfo[];
  recent: AgentInfo[];
}

/**
 * The chats a person started, among those this connection sees. The machine's owner also has the
 * chats from before anyone recorded who started them. Supervisor, bots' direct-message answers and
 * chats on other people's machines (remote panes) are not theirs to list.
 */
export function memberChats(
  agents: readonly AgentInfo[],
  person: { id: string; owner?: boolean },
): MemberChats {
  const theirs = agents
    .filter(
      (agent) =>
        !agent.supervisor &&
        !agent.dmThread &&
        (agent.createdBy
          ? agent.createdBy.id === person.id || (!!person.owner && agent.createdBy.owner === true)
          : !!person.owner),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    running: theirs.filter((agent) => RUNNING.has(agent.status)),
    recent: theirs.filter((agent) => !RUNNING.has(agent.status)).slice(0, RECENT_CHATS),
  };
}

const LABELS: Record<ShareRole, string> = { watch: "Watch", steer: "Steer", admin: "Admin" };

/** "Steer on Concors site", "Watch on 2 chats", or null when they have nothing here. */
export function memberRole(
  grants: readonly AccessGrant[],
  project: { id: string; name: string },
): string | null {
  const whole = workspaceRole(grants, project.id);
  if (whole) return `${LABELS[whole]} on ${project.name}`;
  const chats = grants.filter((grant) => grant.p === project.id && grant.s);
  if (!chats.length) return null;
  const role = chats.reduce<ShareRole | null>((best, grant) => higherRole(best, grant.r), null);
  return role
    ? `${LABELS[role]} on ${chats.length === 1 ? "1 chat" : `${chats.length} chats`}`
    : null;
}

/** Their role on the machine in view, across its workspaces: "Owns this machine", or each role. */
export function memberRoleOnMachine(
  access: {
    machineOwner: { id: string } | null;
    members?: readonly { person: { id: string }; grants: AccessGrant[] }[] | undefined;
  } | null,
  projects: readonly { id: string; name: string }[],
  personId: string,
): string | null {
  if (access?.machineOwner?.id === personId) return "Owns this machine";
  const grants = access?.members?.find((member) => member.person.id === personId)?.grants ?? [];
  const roles = projects.flatMap((project) => memberRole(grants, project) ?? []);
  return roles.length ? roles.join(", ") : null;
}
