import type { LayoutNode, WorkspaceTab } from "@concors/protocol";

export type PaneNode = Extract<LayoutNode, { kind: "pane" }>;

/** Display order follows the saved split tree, never node storage order. */
export function tabPanes(tab: WorkspaceTab): PaneNode[] {
  const nodes = new Map(tab.nodes.map((node) => [node.id, node]));
  const visited = new Set<string>();
  const walk = (id: string): PaneNode[] => {
    if (visited.has(id)) return [];
    visited.add(id);
    const node = nodes.get(id);
    return !node ? [] : node.kind === "pane" ? [node] : [...walk(node.first), ...walk(node.second)];
  };
  return walk(tab.root);
}

/**
 * Whether the tab holds more than one chat, so that its own row cannot speak for each of them.
 * Terminals do not count: a chat beside a terminal is still the tab's only chat.
 */
export function severalChats(tab: WorkspaceTab): boolean {
  return tabPanes(tab).filter((pane) => pane.profile === "chat" && pane.sessionId).length > 1;
}
