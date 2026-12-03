import { createContext, useContext, useEffect, useState } from "react";
import type { DaemonConnection } from "@concors/daemon-client";
import type { View } from "@/navigation";
import {
  answerRole,
  approversOf,
  roleAtLeast,
  sessionRole,
  workspaceRole,
  type AccessStateMessage,
  type AgentInfo,
  type AgentPending,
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

/**
 * Whether this device is the machine's owner: everything machine-wide (Supervisor, schedules,
 * webhooks, bots, the machine's processes) is theirs alone, so nobody else is shown a way in.
 */
export function isMachineOwner(access: AccessStateMessage | null): boolean {
  return !access || access.owner;
}

/** Pages only the machine's owner can use; the machine refuses them to everyone else. */
export const OWNER_ONLY_VIEWS: ReadonlySet<View> = new Set<View>([
  "schedules",
  "webhooks",
  "resources",
]);

/** Where to go instead of a page this person cannot use. */
export function viewFor(view: View, access: AccessStateMessage | null): View {
  return OWNER_ONLY_VIEWS.has(view) && !isMachineOwner(access) ? "projects" : view;
}

/** Follows who this device is on a connection, as `AgentsProvider` does for what is below it. */
export function useConnectionAccess(
  connection: DaemonConnection | null,
): AccessStateMessage | null {
  const [access, setAccess] = useState<{
    connection: DaemonConnection;
    access: AccessStateMessage | null;
  } | null>(null);
  useEffect(
    () => connection?.subscribeAccess((next) => setAccess({ connection, access: next })),
    [connection],
  );
  return access?.connection === connection ? access.access : null;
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

/**
 * Whether this person may answer one of a chat's requests: Steer for most, Admin to allow a
 * command or a secret file (the machine refuses anyone else).
 */
export function canAnswerPending(
  access: AccessStateMessage | null,
  agent: Pick<AgentInfo, "id" | "projectId" | "botId">,
  pending: Pick<AgentPending, "adminOnly">,
): boolean {
  if (!access || access.owner) return true;
  if (agent.botId) return false;
  return roleAtLeast(chatRole(access, agent), answerRole(pending));
}

/**
 * Who may answer this chat's approvals (or the one given), named, with "you" when that includes
 * this device.
 */
export function approverNames(
  access: AccessStateMessage | null,
  agent: Pick<AgentInfo, "id" | "projectId">,
  pending?: Pick<AgentPending, "adminOnly">,
): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const person of approversOf(access, agent, pending)) {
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
