import type { AgentItem } from "@concors/protocol";

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  if (total < 60) return `${total}s`;
  if (total < 3600) return `${Math.floor(total / 60)}m ${total % 60}s`;
  return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`;
}

/**
 * A completed turn's elapsed time belongs to its activity header, or to its last reply. An
 * interrupted turn's activity header says so itself, in place of the turn's own line.
 */
export function completedTurnFooters(
  items: AgentItem[],
  activityByTurn: ReadonlyMap<string, string> = new Map(),
) {
  const replies = new Map<string, string>();
  for (const item of items) if (item.kind === "assistant") replies.set(item.turnId, item.id);
  const durations = new Map<string, string>();
  const hidden = new Set<string>();
  const interrupted = new Set<string>();
  for (const item of items) {
    if (item.kind !== "system" || item.id !== `turn:${item.turnId}`) continue;
    const activity = activityByTurn.get(item.turnId);
    if (item.status === "interrupted" && activity) {
      interrupted.add(activity);
      hidden.add(item.id);
    }
    if (item.status !== "completed") continue;
    const match = /^(\d+)s$/.exec(item.text);
    const target = activityByTurn.get(item.turnId) ?? replies.get(item.turnId);
    if (match && target) {
      durations.set(target, formatDuration(Number(match[1])));
      hidden.add(item.id);
    }
    // With nowhere else to go, a turn under a second would read "Worked for 0s" on a line of its own.
    else if (match && formatDuration(Number(match[1])) === "0s") hidden.add(item.id);
  }
  return { durations, hidden, interrupted };
}
