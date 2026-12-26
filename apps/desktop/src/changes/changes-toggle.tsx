import { FileDiff } from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { PaneHeaderButton } from "@/components/ui/pane-header";
import { toggleChanges, useChangesOpen } from "./open";

/**
 * Opens and shuts a chat's Changes panel: in a pane's header on a desktop, and in the tab strip on a
 * phone, which passes the strip's own button class.
 */
export function ChangesToggle({ sessionId, className }: { sessionId: string; className?: string }) {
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
  return (
    <SidebarTooltip place="title-bar" content={open ? "Hide changes" : "Show changes"}>
      <PaneHeaderButton
        aria-label="Changes"
        aria-pressed={open}
        className={open ? "bg-muted" : "text-muted-foreground hover:text-foreground"}
        onClick={() => toggleChanges(sessionId)}
      >
        <FileDiff />
      </PaneHeaderButton>
    </SidebarTooltip>
  );
}
