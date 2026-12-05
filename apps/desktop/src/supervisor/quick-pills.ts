import {
  QUICK_PILLS_MAX,
  SUPERVISOR_STATUS_TITLE,
  SupervisorStatusSchema,
  allowAllItems,
  quickChoices,
  type AgentInfo,
  type AgentItem,
  type SupervisorStatus,
  type SupervisorStatusItem,
} from "@concors/protocol";

/*
 * The Supervisor's quick action pills, worked out from what the app already has, no model: "Allow N"
 * for the safe approvals the latest status message lists that still wait, and "Decline <item>" for
 * one risky request it would decline. Message pills (what the person might ask next) come from the
 * daemon's small model and follow them, three pills at most.
 */

/** The conversation's latest status message: its ID and what it lists. */
export function latestStatus(
  items: readonly AgentItem[],
): { id: string; status: SupervisorStatus } | null {
  const item = items.findLast((i) => i.kind === "system" && i.title === SUPERVISOR_STATUS_TITLE);
  if (!item) return null;
  try {
    return { id: item.id, status: SupervisorStatusSchema.parse(JSON.parse(item.detail)) };
  } catch {
    return null;
  }
}

export type QuickAction =
  | { kind: "allow"; label: string; statusId: string; entries: string[] }
  | { kind: "decline"; label: string; statusId: string; entryId: string };

/** The request an item still waits with, when it does. */
const stillWaiting = (entry: SupervisorStatusItem, agents: readonly AgentInfo[]) =>
  entry.pendingId
    ? agents.find((a) => a.id === entry.sessionId)?.pending.find((p) => p.id === entry.pendingId)
    : undefined;

/**
 * An item in a word or two, for its pill: a command's first two words ("git push"), a file's name,
 * or else its chat's name.
 */
export function shortName(entry: SupervisorStatusItem): string {
  const command = /^wants to run (.+?)\.?$/i.exec(entry.text)?.[1];
  if (command) return command.split(/\s+/).slice(0, 2).join(" ");
  const file = /^wants to (?:create|edit|change|delete|write) (\S+?)\.?$/i.exec(entry.text)?.[1];
  if (file) return file;
  return entry.chat;
}

/**
 * The action pills: "Allow N" while the latest status message lists safe approvals that still wait
 * (exactly those "Allow all" would answer), then "Decline <item>" for the first risky request it
 * picked to decline that still waits. A risky request never gets an allow pill.
 */
export function quickActions(
  latest: { id: string; status: SupervisorStatus } | null,
  agents: readonly AgentInfo[],
): QuickAction[] {
  if (!latest) return [];
  const actions: QuickAction[] = [];
  const safe = allowAllItems(latest.status).filter((entry) => !!stillWaiting(entry, agents));
  if (safe.length)
    actions.push({
      kind: "allow",
      label: `Allow ${safe.length}`,
      statusId: latest.id,
      entries: safe.map((entry) => entry.id),
    });
  const decline = latest.status.items.find((entry) => {
    if (entry.group !== "your-call" || entry.kind !== "approval" || entry.outcome) return false;
    if (entry.pick !== "decline") return false;
    const pending = stillWaiting(entry, agents);
    return !!pending && !!quickChoices(pending);
  });
  if (decline)
    actions.push({
      kind: "decline",
      label: `Decline ${shortName(decline)}`,
      statusId: latest.id,
      entryId: decline.id,
    });
  return actions;
}

export type QuickPill = QuickAction | { kind: "message"; label: string };

/** Action pills first, then the messages, three at most and no label twice. */
export function quickPills(
  actions: readonly QuickAction[],
  messages: readonly string[],
): QuickPill[] {
  const pills: QuickPill[] = [...actions];
  for (const label of messages)
    if (!pills.some((p) => p.label.toLowerCase() === label.toLowerCase()))
      pills.push({ kind: "message", label });
  return pills.slice(0, QUICK_PILLS_MAX);
}

/**
 * What the suggestions are about, as one string: the latest status message as it is now, what waits
 * on the person, and the conversation's latest message. They are asked for again when it changes.
 */
export function suggestKey(items: readonly AgentItem[], agents: readonly AgentInfo[]): string {
  const status = items.findLast((i) => i.kind === "system" && i.title === SUPERVISOR_STATUS_TITLE);
  const message = items.findLast(
    (i) => (i.kind === "user" || i.kind === "assistant") && i.presentation?.type !== "thinking",
  );
  const waiting = agents
    .flatMap((a) => (a.supervisor ? [] : a.pending.map((p) => p.id)))
    .sort()
    .join(",");
  return [
    status ? `${status.id}:${status.detail.length}:${status.detail}` : "",
    waiting,
    message?.id ?? "",
  ].join("|");
}
