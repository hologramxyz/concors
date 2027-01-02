import type { LayoutNode, WorkspaceTab } from "@concors/protocol";
import { mainPane } from "./tab-title";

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
 * Whether the tab's own row cannot speak for this pane's chat, so that the pane needs the chat's
 * actions itself. The row acts on the main pane's chat, and only while that is the tab's one chat:
 * beside another chat it offers no fork. A terminal is no chat, wherever it sits.
 */
export function chatNeedsOwnActions(tab: WorkspaceTab, pane: PaneNode): boolean {
  if (pane.profile !== "chat" || !pane.sessionId) return false;
  // Counted as the row counts them: a chat pane not yet started already takes the row's fork away.
  const chats = tabPanes(tab).filter((item) => item.profile === "chat");
  return chats.length > 1 || mainPane(tab)?.id !== pane.id;
}
