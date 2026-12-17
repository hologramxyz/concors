import { useSyncExternalStore } from "react";
import {
  Download,
  LoaderCircle,
  MessageSquarePlus,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import type { TreeStore } from "./tree-store";
import type { FileActions } from "./use-file-actions";

/**
 * The bar over the bottom of the tree: what a drop would do, what was just done and how to undo
 * it, or what can be done with several selected files. It floats, so showing it moves no rows.
 */
export function PanelBar({
  store,
  actions,
  canDownload,
  canAddToChat,
  onAddToChat,
  onRemove,
}: {
  store: TreeStore;
  actions: FileActions;
  canDownload(paths: readonly string[]): boolean;
  canAddToChat(): boolean;
  onAddToChat(paths: readonly string[]): void;
  onRemove(paths: readonly string[]): void;
}) {
  useSyncExternalStore(store.subscribe, store.snapshot);
  const { notice } = actions;
  const selected = [...store.selected];
  if (store.drop !== null)
    return (
      // Out of the pointer's way, or appearing under it would interrupt the drag.
      <div className={`${bar} pointer-events-none`}>
        <span className="min-w-0 flex-1 truncate py-1">{store.dropText}</span>
      </div>
    );
  if (notice) {
    const { undo } = notice;
    return (
      <div role={notice.kind === "error" ? "alert" : "status"} className={bar}>
        {notice.kind === "working" && (
          <LoaderCircle
            aria-hidden
            className="size-ds-icon-sm shrink-0 animate-spin text-fg-secondary"
          />
        )}
        <span
          className={`min-w-0 flex-1 py-1 ${notice.kind === "error" ? "text-status-danger" : "truncate"}`}
        >
          {notice.text}
        </span>
        {undo && (
          <Button variant="ghost" onClick={() => actions.undo(undo)}>
            Undo
          </Button>
        )}
        {notice.kind !== "working" && <BarButton label="Dismiss" icon={X} run={actions.dismiss} />}
      </div>
    );
  }
  if (selected.length < 2) return null;
  return (
    <div role="group" aria-label="Selected files" className={bar}>
      <span className="min-w-0 flex-1 truncate py-1">{selected.length} selected</span>
      <BarButton
        label="Add to chat"
        icon={MessageSquarePlus}
        disabled={!canAddToChat()}
        run={() => onAddToChat(selected)}
      />
      <BarButton
        label="Download"
        icon={Download}
        disabled={!canDownload(selected)}
        run={() => actions.download(selected)}
      />
      {actions.canManage && (
        <BarButton label="Delete" icon={Trash2} run={() => onRemove(selected)} />
      )}
      <BarButton label="Clear selection" icon={X} run={() => store.select(null)} />
    </div>
  );
}
const bar =
  "absolute inset-x-ds-2 bottom-ds-2 z-20 flex min-h-(--ds-size-row) items-center gap-ds-1 rounded-ds-lg ds-glass py-ds-1 pr-ds-1 pl-ds-3 text-ui text-fg-primary";

function BarButton({
  label,
  icon: Icon,
  disabled = false,
  run,
}: {
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  run(): void;
}) {
  return (
    <SidebarTooltip place="above" content={label}>
      <Button
        size="icon"
        variant="ghost"
        aria-label={label}
        disabled={disabled}
        onClick={run}
        className="text-fg-secondary"
      >
        <Icon className="size-ds-icon-sm" />
      </Button>
    </SidebarTooltip>
  );
}
