import {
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
 * The one suggestion in the Supervisor's reply box, in plain words and never a command: allowing the
 * safe requests the latest status message lists that still wait; else declining the risky request it
 * would decline; else the message the small model thinks the person will send next. The first two
 * are worked out here, from what the app already has; sent unchanged, the app does them.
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

/** What an accepted suggestion does when it is sent unchanged, besides being the person's words. */
export type SuggestionAction =
  | { kind: "allow"; statusId: string; entries: string[] }
  | { kind: "decline"; statusId: string; entryId: string };

export interface ReplySuggestion {
  text: string;
  action?: SuggestionAction;
}

/** The request an item still waits with, when it does. */
const stillWaiting = (entry: SupervisorStatusItem, agents: readonly AgentInfo[]) =>
  entry.pendingId
    ? agents.find((a) => a.id === entry.sessionId)?.pending.find((p) => p.id === entry.pendingId)
    : undefined;

/** A command's arguments after its program and subcommand, flags left out. */
const args = (command: string) =>
  command
    .split(/\s+/)
    .slice(2)
    .filter((word) => !word.startsWith("-"));

/**
 * What a request does, in plain words and never its command: "the push to main", "the install",
 * "the change to cart.js"; else what its chat asks.
 */
export function plainRequest(entry: SupervisorStatusItem): string {
  // The daemon names it in plain words already.
  if (entry.noun) return entry.noun;
  const command = /^wants to run (.+?)\.?$/i.exec(entry.text)?.[1]?.trim();
  if (command) {
    const words = command.replace(/^(?:sudo|env)\s+/, "").split(/\s+/);
    const [program = "", sub = ""] = words;
    if (program === "git") {
      if (sub === "push") {
        const branch = args(command).at(1)?.replace(/^.*:/, "");
        return branch ? `the push to ${branch}` : "the push";
      }
      const git: Record<string, string> = {
        merge: "the merge",
        reset: "the reset",
        rebase: "the rebase",
        commit: "the commit",
        checkout: "the branch switch",
        switch: "the branch switch",
        branch: "the branch change",
        pull: "the pull",
        fetch: "the fetch",
        clean: "the clean up",
        stash: "the stash",
        tag: "the tag",
      };
      return git[sub] ?? "the git change";
    }
    if (/^(?:rm|rmdir|unlink|trash)$/.test(program)) return "the delete";
    if (/^(?:curl|wget)$/.test(program)) return "the download";
    if (/^(?:chmod|chown|chgrp)$/.test(program)) return "the permission change";
    if (
      /^(?:npm|pnpm|yarn|bun|pip|pip3|brew|cargo|gem|go)$/.test(program) &&
      /^(?:i|install|add|remove|uninstall|get)$/.test(sub)
    )
      return /^(?:remove|uninstall)$/.test(sub) ? "the uninstall" : "the install";
    if (/^(?:npx|pnpx|bunx)$/.test(program)) return "the download and run";
    return `${entry.chat}'s command`;
  }
  const file = /^wants to (create|edit|change|delete|write) (\S+?)\.?$/i.exec(entry.text);
  if (file?.[2])
    return file[1]?.toLowerCase() === "delete"
      ? `the delete of ${file[2]}`
      : `the change to ${file[2]}`;
  return `${entry.chat}'s request`;
}

/**
 * The reply box's one suggestion: "Allow the N safe requests" while the latest status message lists
 * safe approvals that still wait (exactly those "Allow all" answers); else "Decline <what it does>"
 * for the first risky request it would decline that still waits; else the model's next message;
 * else none. A risky request is never offered to allow.
 */
export function replySuggestion(
  latest: { id: string; status: SupervisorStatus } | null,
  agents: readonly AgentInfo[],
  next: string | undefined,
  /** The open workspaces, whose chats Overview lists; without them, every chat counts. */
  open?: ReadonlySet<string>,
): ReplySuggestion | null {
  if (latest) {
    const safe = allowAllItems(latest.status).filter((entry) => !!stillWaiting(entry, agents));
    if (safe.length)
      return {
        text:
          safe.length === 1 ? "Allow the safe request" : `Allow the ${safe.length} safe requests`,
        action: { kind: "allow", statusId: latest.id, entries: safe.map((entry) => entry.id) },
      };
    const decline = latest.status.items.find((entry) => {
      if (entry.group !== "your-call" || entry.kind !== "approval" || entry.outcome) return false;
      if (entry.pick !== "decline") return false;
      const pending = stillWaiting(entry, agents);
      return !!pending && !!quickChoices(pending);
    });
    if (decline)
      return {
        text: `Decline ${plainRequest(decline)}`,
        action: { kind: "decline", statusId: latest.id, entryId: decline.id },
      };
  }
  // With no chats at all there is nothing to suggest: the box's own "Ask anything…". Nor is
  // finished work offered when nothing has finished.
  const chats = agents.filter((agent) => !agent.supervisor && (!open || open.has(agent.projectId)));
  if (!next || !chats.length) return null;
  if (FINISHED.test(next) && !chats.some((agent) => agent.status === "done")) return null;
  return { text: next };
}

/** A suggestion about finished work: "Show what finished", "What got done?". */
const FINISHED = /\b(?:finish(?:ed)?|done|completed?)\b/i;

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
