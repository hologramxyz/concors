import type { Machine } from "@concors/api-client";
import type { AgentAccount, AgentInfo, ProviderStatus, WorkspaceSnapshot } from "@concors/protocol";
import { LOCAL_HOST, type Host } from "@/workspace/machines";
import { mainPane } from "@/workspace/tab-title";

/** The steps, in order, as the rail lists them. */
export const SETUP_STEPS = [
  "Where agents run",
  "Your agents",
  "First workspace",
  "Your phone",
  "First agent",
] as const;

export type AgentReadiness = "ready" | "sign-in" | "checking" | "installing" | "missing";

/**
 * Where one agent stands: installed and signed in is ready to start a chat. An account not read
 * yet is being checked (`undefined`); one the machine cannot tell about (`null`, or an older
 * daemon) is left to the agent's own first run rather than blocking setup.
 */
export function agentReadiness(
  provider: Pick<ProviderStatus, "installed" | "installStatus">,
  account: Pick<AgentAccount, "status"> | null | undefined,
  accounts: boolean,
): AgentReadiness {
  if (!provider.installed)
    return provider.installStatus === "installing" ? "installing" : "missing";
  if (!accounts || account === null) return "ready";
  if (account === undefined) return "checking";
  return account.status === "disconnected" || account.status === "pending" ? "sign-in" : "ready";
}

/** A chat nobody has written in yet, which setup can hand its first task. */
export function isUntouchedChat(agent: Pick<AgentInfo, "status" | "turnId"> | undefined) {
  return !!agent && agent.status === "idle" && agent.turnId === null;
}

/**
 * Where the first task goes: the selected tab of the chosen workspace when its main pane is a chat
 * nobody wrote in yet. That chat's agent already started behind setup, so the task only switches
 * it to the agent and model chosen here and sends.
 */
export function firstChatTarget(workspace: WorkspaceSnapshot | null | undefined) {
  const project =
    workspace?.projects.find((candidate) => candidate.id === workspace.selection?.projectId) ??
    workspace?.projects[0];
  if (!project) return null;
  const tab =
    project.tabs.find((candidate) => candidate.id === workspace?.selection?.tabId) ??
    project.tabs[0];
  const pane = tab && mainPane(tab);
  return { project, tab, sessionId: pane?.profile === "chat" ? pane.sessionId : null };
}

/**
 * The machine Concors is already on, when it is not this computer. Someone who opens setup again
 * from the menu while on a cloud machine or their own server carries on with it rather than being
 * offered another. Until the machine list loads it counts as a cloud machine, so the step does not
 * jump from the size picker to the machine; a machine no longer in the list is not followed.
 */
export function currentMachine(
  selected: Pick<Host, "machineId" | "label">,
  machines: readonly Pick<Machine, "id" | "name" | "provider">[] | null,
): { where: "cloud" | "server"; machineId: string; name: string } | null {
  if (selected.machineId === LOCAL_HOST.machineId) return null;
  const machine = machines?.find((candidate) => candidate.id === selected.machineId);
  if (machines && !machine) return null;
  return {
    where: machine?.provider === "external" ? "server" : "cloud",
    machineId: selected.machineId,
    name: machine?.name ?? selected.label,
  };
}

/** Statuses a machine never comes back from, so setup does not offer it. */
const GONE_STATUSES = new Set<Machine["status"]>(["deleting", "deleted", "error"]);

/**
 * The machines of one kind the account already has, which setup offers before a new one: someone
 * who owns a cloud machine is not sent to payment because Concors happens to be on this computer.
 */
export function ownedMachines<T extends Pick<Machine, "provider" | "status">>(
  machines: readonly T[] | null,
  where: "cloud" | "server",
): T[] {
  return (machines ?? []).filter(
    (machine) =>
      !GONE_STATUSES.has(machine.status) &&
      (machine.provider === "external") === (where === "server"),
  );
}

/**
 * Where the first step starts: what was chosen before, then the machine Concors is on, then a
 * kind of machine the account already has, and only then a new cloud machine.
 */
export function initialWhere(
  chosen: "local" | "cloud" | "server" | undefined,
  current: { where: "cloud" | "server" } | null,
  machines: readonly Pick<Machine, "provider" | "status">[] | null,
): "local" | "cloud" | "server" {
  if (chosen) return chosen;
  if (current) return current.where;
  if (ownedMachines(machines, "cloud").length > 0) return "cloud";
  if (ownedMachines(machines, "server").length > 0) return "server";
  return "cloud";
}
