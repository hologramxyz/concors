import { createContext, useContext } from "react";
import {
  approversOf,
  roleAtLeast,
  sessionRole,
  workspaceRole,
  type AccessStateMessage,
  type AgentInfo,
  type Person,
  type ShareRole,
} from "@concors/protocol";

/*
 * Who this device is on the connected machine, for showing names and hiding controls the machine
 * would refuse anyway (it enforces every role; see the daemon's access/policy.ts). Null on a
 * machine that predates sharing, and before the machine says: then this is the owner.
 */
export const TeamAccessContext = createContext<AccessStateMessage | null>(null);

export function useTeamAccess(): AccessStateMessage | null {
  return useContext(TeamAccessContext);
}

/** Whether a message, approval or chat came from the person on this device. */
export function isMe(person: Person | undefined, access: AccessStateMessage | null): boolean {
  if (!person) return true;
  if (!access) return person.owner === true;
  return person.id === access.you.id || (person.owner === true && access.owner);
}

/** The name to show for someone: their own, or the machine owner's, or a plain fallback. */
export function personName(person: Person, access: AccessStateMessage | null): string {
  if (person.name) return person.name;
  if (person.owner) return access?.machineOwner?.name || "Owner";
  return "Teammate";
}

/** "Tong", "Tong or Dashk", "Tong, Dashk or Simone". */
export function namesList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

/** The role on a chat, or null for the owner (who may do everything). */
export function chatRole(
  access: AccessStateMessage | null,
  agent: Pick<AgentInfo, "id" | "projectId">,
): ShareRole | null {
  if (!access || access.owner) return null;
  return sessionRole(access.grants, agent.projectId, agent.id);
}

export function canSteerChat(
  access: AccessStateMessage | null,
  agent: Pick<AgentInfo, "id" | "projectId" | "botId">,
): boolean {
  if (!access || access.owner) return true;
  if (agent.botId) return false;
  return roleAtLeast(chatRole(access, agent), "steer");
}

/** Terminals, every file and the workspace's settings: Admins and the owner. */
export function canAdminWorkspace(access: AccessStateMessage | null, projectId: string): boolean {
  if (!access || access.owner) return true;
  return roleAtLeast(workspaceRole(access.grants, projectId), "admin");
}

/** Layout and new chats: Steer on the workspace. */
export function canSteerWorkspace(access: AccessStateMessage | null, projectId: string): boolean {
  if (!access || access.owner) return true;
  return roleAtLeast(workspaceRole(access.grants, projectId), "steer");
}

/** Who may answer this chat's approvals, named, with "you" when that includes this device. */
export function approverNames(
  access: AccessStateMessage | null,
  agent: Pick<AgentInfo, "id" | "projectId">,
): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const person of approversOf(access, agent)) {
    if (seen.has(person.id)) continue;
    seen.add(person.id);
    names.push(isMe(person, access) ? "you" : personName(person, access));
  }
  return names;
}

/** Initials for an avatar: the first letter of the name. */
export function initial(name: string): string {
  return (name.trim()[0] ?? "?").toUpperCase();
}
