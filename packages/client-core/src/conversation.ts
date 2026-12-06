import type { AgentItem, WorkspaceSnapshot } from "@concors/protocol";
export function mergeItems(current: AgentItem[], incoming: AgentItem[]): AgentItem[] {
  const map = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    const prior = map.get(item.id);
    if (!prior || prior.revision <= item.revision) map.set(item.id, item);
  }
  return [...map.values()].sort((a, b) => a.position - b.position);
}
/**
 * `mergeItems(current, [item])` for a `current` that is already a merge result (unique ids, in
 * position order), without rebuilding and sorting it: a streamed update to a row near the end
 * replaces it in place, and a new last row is appended. Anything else takes the full merge.
 * A stale revision returns `current` itself, so nothing downstream sees a change.
 */
export function mergeItem(current: AgentItem[], item: AgentItem): AgentItem[] {
  for (let index = current.length - 1; index >= 0; index--) {
    const prior = current[index];
    if (prior?.id !== item.id) continue;
    if (prior.revision > item.revision) return current;
    if (prior.position !== item.position) return mergeItems(current, [item]);
    const items = current.slice();
    items[index] = item;
    return items;
  }
  const last = current.at(-1);
  return !last || last.position < item.position ? [...current, item] : mergeItems(current, [item]);
}
export function findSession(workspace: WorkspaceSnapshot, sessionId: string) {
  for (const project of workspace.projects)
    for (const tab of project.tabs)
      for (const pane of tab.nodes)
        if (pane.kind === "pane" && pane.sessionId === sessionId) return { project, tab, pane };
  return null;
}
