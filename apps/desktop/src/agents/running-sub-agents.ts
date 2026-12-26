import {
  SUB_AGENT_STEPS,
  type AgentActivityStep,
  type AgentInfo,
  type AgentItem,
} from "@concors/protocol";
import { LIVE_SUB_AGENT, type SubAgentTarget } from "./sub-agent-context";

/** One sub-agent still working: what a chat pins so it stays in view while the timeline scrolls. */
export interface RunningSubAgent extends SubAgentTarget {
  key: string;
  /** What it was asked to do, from the call that started it. */
  task: string;
  steps: AgentActivityStep[];
  /** How it ended, once it has; absent while it works. */
  finished?: "done" | "failed" | undefined;
}

type ChatTurn = Pick<AgentInfo, "status" | "backgroundAgents"> & { turnId: string | null };

/** The chat's rows that mention sub-agents, the separately tracked copy winning as the fresher. */
export function knownSubAgentRows(items: readonly AgentItem[], tracked: readonly AgentItem[]) {
  const ids = new Set(tracked.map((item) => item.id));
  return [
    ...items.filter((item) => item.presentation?.type === "sub_agent" && !ids.has(item.id)),
    ...tracked,
  ].sort((a, b) => a.position - b.position);
}

/** A child that ended badly, by however its CLI words it ("failed", "errored", "interrupted"). */
export const FAILED_SUB_AGENT = /fail|error|interrupt|cancel|abort|kill/i;

/**
 * A chat's sub-agents in the order they started: those working now, and those of its latest batch
 * that have finished. A newer batch takes over from an older one's finished sub-agents. The strip
 * above the composer shows only the working ones (`runningSubAgents`).
 *
 * A row alone cannot say what is working: a finished turn leaves nothing running except what was
 * sent to the background, and Codex reports one child across several calls (spawn, then wait), so
 * the latest call speaks for it.
 */
export function pinnedSubAgents(rows: readonly AgentItem[], chat: ChatTurn): RunningSubAgent[] {
  const turnActive = chat.status === "working" || chat.status === "needs_input";
  const found = new Map<string, { task: string; turnId: string; agent: RunningSubAgent }>();
  let latestTurn: string | null = null;
  for (const row of rows) {
    const data = row.presentation;
    // Progress notes about a child, whose status is an event name rather than its state.
    if (data?.type !== "sub_agent" || row.title === "Sub-agent activity") continue;
    latestTurn = row.turnId;
    const live =
      row.status !== "failed" &&
      row.status !== "interrupted" &&
      ((turnActive && row.turnId === chat.turnId) ||
        (!!data.background && row.status === "running" && (chat.backgroundAgents ?? 0) > 0));
    const children = data.children ?? [];
    const steps = data.activity ?? [];
    const task = (key: string) => found.get(key)?.task ?? row.text;
    const ended = (working: boolean, status: string): RunningSubAgent["finished"] =>
      working
        ? undefined
        : row.status === "failed" || row.status === "interrupted" || FAILED_SUB_AGENT.test(status)
          ? "failed"
          : "done";
    if (!children.length) {
      found.set(row.id, {
        task: task(row.id),
        turnId: row.turnId,
        agent: {
          key: row.id,
          item: row,
          task: task(row.id),
          steps,
          finished: ended(live && row.status === "running", row.status),
        },
      });
      continue;
    }
    children.forEach((child, index) => {
      found.set(child.id, {
        task: task(child.id),
        turnId: row.turnId,
        agent: {
          key: child.id,
          item: row,
          childId: child.id,
          index: children.length > 1 ? index : undefined,
          task: task(child.id),
          steps: children.length > 1 ? steps.filter((step) => step.childId === child.id) : steps,
          finished: ended(live && LIVE_SUB_AGENT.includes(child.status), child.status),
        },
      });
    });
  }
  return [...found.values()].flatMap(({ agent, turnId }) =>
    !agent.finished || turnId === latestTurn ? [agent] : [],
  );
}

/** Which sub-agents are working now, in the order they started. */
export function runningSubAgents(rows: readonly AgentItem[], chat: ChatTurn): RunningSubAgent[] {
  return pinnedSubAgents(rows, chat).filter((agent) => !agent.finished);
}

/**
 * The timeline rows the strip above the composer speaks for, each with the sub-agents it still
 * shows. A working sub-agent shows once, in the strip, so its call's row keeps only those that
 * have ended, each with how it ended: one that finishes or fails while its siblings still work
 * must not vanish from both places. A row with none left to show stays out, as does an earlier
 * call of the same turn about the same sub-agents (Codex's spawn, then wait), whose latest call
 * speaks for them. An earlier turn's call is not here: it keeps its place, with the reports it has.
 */
export function rowsShownPinned(
  rows: readonly AgentItem[],
  running: readonly RunningSubAgent[],
): Map<string, readonly string[]> {
  const working = new Map(running.map((agent) => [agent.key, agent.item.turnId]));
  const latest = new Map<string, string>();
  for (const row of rows) {
    if (row.presentation?.type !== "sub_agent") continue;
    for (const child of row.presentation.children ?? []) {
      latest.set(`${row.turnId}\n${child.id}`, row.id);
    }
  }
  const held = new Map<string, readonly string[]>();
  for (const row of rows) {
    if (row.presentation?.type !== "sub_agent") continue;
    const children = row.presentation.children ?? [];
    if (!children.length) {
      if (working.has(row.id)) held.set(row.id, []);
      continue;
    }
    if (!children.some((child) => working.get(child.id) === row.turnId)) continue;
    held.set(
      row.id,
      children
        .filter(
          (child) =>
            working.get(child.id) !== row.turnId &&
            !LIVE_SUB_AGENT.includes(child.status) &&
            latest.get(`${row.turnId}\n${child.id}`) === row.id,
        )
        .map((child) => child.id),
    );
  }
  return held;
}

/**
 * The kinds each CLI gives a sub-agent when nothing more specific was asked for: Claude Code's
 * "general-purpose", OpenCode's "general", Codex's "default". Nearly every sub-agent is one, so
 * naming it on every row tells the reader nothing; the task beside it does.
 */
const DEFAULT_SUB_AGENT_TYPES = new Set(["general-purpose", "general", "default"]);

/** What a sub-agent's row is headed with: its kind when it has a telling one, numbered among siblings. */
export function subAgentLabel(agentType: string | undefined, index?: number): string {
  const type = agentType?.trim();
  const named = type && !DEFAULT_SUB_AGENT_TYPES.has(type.toLowerCase()) ? type : "Sub-agent";
  return index === undefined ? named : `${named} ${index + 1}`;
}

/** "3 steps", or "40+ steps" once a row has started dropping its oldest. */
export function stepCount(steps: readonly unknown[]): string | null {
  if (!steps.length) return null;
  if (steps.length >= SUB_AGENT_STEPS) return `${steps.length}+ steps`;
  return `${steps.length} ${steps.length === 1 ? "step" : "steps"}`;
}
