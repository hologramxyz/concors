import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import { FileDiff } from "lucide-react";
import { cn } from "@/lib/utils";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { PaneHeaderButton } from "@/components/ui/pane-header";
import { describeChange, type ChangeSummary } from "./change-summary";
import { setChangesOpen, toggleChanges, useChangesOpen } from "./open";

/** The size of a change as its lines added and removed, or its files when there are no lines. */
export function ChangeSize({ summary }: { summary: ChangeSummary }) {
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
  /** The size of the branch's change, committed or not, shown beside the icon. */
  summary?: ChangeSummary | null;
}) {
  const open = useChangesOpen(sessionId);
  // On a phone the panel opens beside or under the chat and the button keeps the focus, outside the
  // panel's own Escape. However the panel closes, focus it held comes back here, not to nothing.
  const button = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(open);
  useEffect(() => {
    const closed = wasOpen.current && !open;
    wasOpen.current = open;
    if (!closed) return;
    const frame = requestAnimationFrame(() => {
      const held = document.activeElement;
      if (held && held !== document.body && !held.closest(".changes-panel")) return;
      // Hidden where "…" holds Changes instead: focus goes back there, not here.
      if (button.current?.getClientRects().length) button.current.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);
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
        ref={button}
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
