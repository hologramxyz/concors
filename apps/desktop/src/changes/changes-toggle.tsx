import { FileDiff } from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { PaneHeaderButton } from "@/components/ui/pane-header";
import type { ChangeSummary } from "./change-summary";
import { toggleChanges, useChangesOpen } from "./open";

/**
 * Opens and shuts a chat's Changes panel: in a pane's header on a desktop, and in the tab strip on a
 * phone, which passes the strip's own button class.
 */
export function ChangesToggle({
  sessionId,
  className,
  summary,
}: {
  sessionId: string;
  className?: string;
  /** On a desktop, the size of the uncommitted change, shown beside the icon. */
  summary?: ChangeSummary | null;
}) {
  const open = useChangesOpen(sessionId);
  if (className)
    return (
      <button
        type="button"
        className={className}
        aria-label="Changes"
        aria-pressed={open}
        onClick={() => toggleChanges(sessionId)}
      >
        <FileDiff aria-hidden="true" />
      </button>
    );
  const sized = !!summary && summary.files > 0;
  const lines = summary ? summary.additions + summary.deletions : 0;
  const described = summary
    ? `${summary.files} ${summary.files === 1 ? "file" : "files"} changed, ${summary.additions} added, ${summary.deletions} removed`
    : "";
  return (
    <SidebarTooltip place="title-bar" content={open ? "Hide changes" : "Show changes"}>
      <PaneHeaderButton
        aria-label="Changes"
        aria-description={sized ? described : undefined}
        aria-pressed={open}
        className={cn(
          "flex items-center gap-ds-1",
          open ? "bg-muted" : "text-muted-foreground hover:text-foreground",
        )}
        onClick={() => toggleChanges(sessionId)}
      >
        <FileDiff />
        {sized && (
          <span data-change-size className="text-xs tabular-nums">
            {summary.additions > 0 && (
              <span className="text-status-success">+{summary.additions}</span>
            )}
            {summary.deletions > 0 && (
              <span className="ml-ds-1 text-status-danger">−{summary.deletions}</span>
            )}
            {lines === 0 && <span>{summary.files}</span>}
          </span>
        )}
      </PaneHeaderButton>
    </SidebarTooltip>
  );
}
