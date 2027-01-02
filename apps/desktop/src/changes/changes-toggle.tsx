import type { KeyboardEvent } from "react";
import { FileDiff } from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { PaneHeaderButton } from "@/components/ui/pane-header";
import { describeChange, type ChangeSummary } from "./change-summary";
import { setChangesOpen, toggleChanges, useChangesOpen } from "./open";

/**
 * Opens and shuts a chat's Changes panel: in a pane's header on a desktop, and in the tab strip on a
 * phone, which passes the strip's own button class.
 */
function ChangeSize({ summary }: { summary: ChangeSummary }) {
  const lines = summary.additions + summary.deletions;
  return (
    <span data-change-size className="text-xs tabular-nums">
      {summary.truncated ? (
        // A list cut short cannot total its lines; say how many files it got to.
        <span>{summary.files}+</span>
      ) : (
        <>
          {summary.additions > 0 && (
            <span className="text-status-success">+{summary.additions}</span>
          )}
          {summary.deletions > 0 && (
            <span className="ml-ds-1 text-status-danger">−{summary.deletions}</span>
          )}
          {lines === 0 && <span>{summary.files}</span>}
        </>
      )}
    </span>
  );
}

export function ChangesToggle({
  sessionId,
  className,
  summary,
}: {
  sessionId: string;
  className?: string;
  /** The size of the branch's change, committed or not, shown beside the icon. */
  summary?: ChangeSummary | null;
}) {
  const open = useChangesOpen(sessionId);
  const sized = !!summary && summary.files > 0;
  const described = sized ? describeChange(summary) : undefined;
  // Opening it from here leaves the focus here, so Escape shuts it from here as it does inside it.
  const keyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !open || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    setChangesOpen(sessionId, false);
  };
  if (className)
    return (
      <button
        type="button"
        className={className}
        data-sized={sized || undefined}
        aria-label="Changes"
        data-changes-toggle=""
        aria-description={described}
        aria-pressed={open}
        onClick={() => toggleChanges(sessionId)}
        onKeyDown={keyDown}
      >
        <FileDiff aria-hidden="true" />
        {sized && <ChangeSize summary={summary} />}
      </button>
    );
  return (
    // The tooltip is the button's description, so the size is said there too.
    <SidebarTooltip
      place="title-bar"
      content={`${open ? "Hide changes" : "Show changes"}${described ? `: ${described}` : ""}`}
    >
      <PaneHeaderButton
        aria-label="Changes"
        data-changes-toggle=""
        aria-description={described}
        aria-pressed={open}
        className={cn(
          "flex items-center gap-ds-1",
          open ? "bg-muted" : "text-muted-foreground hover:text-foreground",
        )}
        onClick={() => toggleChanges(sessionId)}
        onKeyDown={keyDown}
      >
        <FileDiff />
        {sized && <ChangeSize summary={summary} />}
      </PaneHeaderButton>
    </SidebarTooltip>
  );
}
