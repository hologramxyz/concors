import { WorkspaceTree, type WorkspaceTreeProps } from "@/workspace/workspace-tree";
import { useChatMenu } from "./chat-menu-context";

/**
 * Desktop's workspace tree in the phone's sidebar. A workspace row only folds where the header has
 * the project button, since the phone opens tabs from their rows; on an unfolded phone, whose
 * header has none, the row opens its project as on desktop (`workspaceTap` "open"). Its chat menus share
 * the phone's one undo with the Tabs sheet.
 */
export function MobileWorkspaceTree(props: Omit<WorkspaceTreeProps, "rowActions">) {
  return <WorkspaceTree {...props} rowActions={useChatMenu() ?? undefined} />;
}
