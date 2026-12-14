import { GitPullRequest } from "lucide-react";
import { cn } from "cn";
import { SidebarItem } from "@/components/ui/sidebar-item";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { totalOpenCount } from "./store";
import { usePullRequests } from "./use-pull-requests";

export function PullRequestsNav({
  workspace,
  selected,
  compact = false,
  onClick,
  onIntent,
}: {
  workspace: WorkspaceSnapshot | null;
  selected: boolean;
  compact?: boolean;
  onClick: () => void;
  onIntent?: () => void;
}) {
  const { workspaces } = usePullRequests(workspace);
  const count = totalOpenCount(workspaces.values());
  return (
    <SidebarItem
      type="button"
      onClick={onClick}
      onPointerEnter={onIntent}
      onPointerDown={onIntent}
      onFocus={onIntent}
      aria-label="Pull requests"
      selected={selected}
      className={cn(
        !selected && "text-fg-secondary",
        compact && "sidebar-rail-control justify-center px-0 [&>span:empty]:hidden",
      )}
      icon={<GitPullRequest className="size-ds-icon-sm shrink-0" aria-hidden="true" />}
      label={compact ? undefined : "Pull requests"}
      trailing={
        !compact && count > 0 ? <span className="text-xs tabular-nums">{count}</span> : undefined
      }
    />
  );
}
