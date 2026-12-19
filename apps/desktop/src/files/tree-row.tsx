import { memo, useSyncExternalStore, type CSSProperties } from "react";
import { ArrowRight, ChevronRight, Ellipsis, File, Folder, FolderOpen, Link2 } from "lucide-react";
import type { FileChange, FileEntry } from "@concors/protocol";
import { cn } from "cn";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { FileTypeIcon } from "./file-type-icon";
import { baseName } from "./paths";
import { isOpenable, MAX_PINNED, ROW_HEIGHT, rowIndent, useTree } from "./tree-context";
import { CURSOR, DROP, SELECTED } from "./tree-store";

const CHANGE: Record<FileChange["change"], { letter: string; label: string; color: string }> = {
  modified: { letter: "M", label: "Modified", color: "text-status-warning" },
  added: { letter: "A", label: "Added", color: "text-status-success" },
  deleted: { letter: "D", label: "Deleted", color: "text-status-danger" },
  conflicted: { letter: "!", label: "Has conflicts", color: "text-status-danger" },
};
const HOVER_BUTTON =
  "size-(--ds-size-control-sm) shrink-0 items-center justify-center rounded-ds-sm text-fg-secondary hover:bg-fill-active hover:text-fg-primary";

/**
 * One file or folder. Clicks, keys and drags are handled once by the tree around it, which reads
 * what the row stands for from its data attributes.
 */
export const TreeRow = memo(function TreeRow({
  head,
  path,
  kind,
  depth,
  open = false,
  named,
  detail,
}: {
  /** The first folder sharing this row; `path` is the last, and what actions apply to. */
  head: string;
  path: string;
  kind: FileEntry["kind"] | "deleted";
  depth: number;
  open?: boolean;
  /** Shown instead of what `head` and `path` spell out. */
  named?: string;
  /** Shown after the name where the tree around it does not say where the file is. */
  detail?: string;
}) {
  const { store, changes, activePath, compact, canCreate } = useTree();
  const flags = useSyncExternalStore(store.subscribe, () => store.flags(head, path));
  const directory = kind === "directory";
  const name = named ?? baseName(head) + path.slice(head.length);
  const usable = isOpenable(kind);
  const active = kind === "file" && path === activePath;
  const change = directory ? undefined : changes.byPath.get(path);
  const inside = directory && !open ? changes.byFolder.get(head) : undefined;
  const status = change
    ? CHANGE[change].label
    : inside
      ? `${inside} changed ${inside === 1 ? "file" : "files"}`
      : undefined;
  const pinned = directory && open && !compact && depth < MAX_PINNED;
  const Icon = directory ? (open ? FolderOpen : Folder) : kind === "symlink" ? Link2 : File;
  const style: CSSProperties = pinned
    ? { position: "sticky", top: depth * ROW_HEIGHT, zIndex: MAX_PINNED - depth }
    : {};
  return (
    <div
      role="treeitem"
      tabIndex={-1}
      aria-label={name}
      aria-level={depth + 1}
      aria-expanded={directory ? open : undefined}
      aria-selected={!!(flags & SELECTED)}
      aria-current={active ? "true" : undefined}
      aria-disabled={usable ? undefined : true}
      aria-description={status}
      draggable={!compact && kind !== "deleted"}
      data-path={path}
      data-head={head}
      data-kind={kind}
      data-depth={depth}
      style={style}
      // Solid only where files scroll behind it; elsewhere the page shows through.
      className={cn("group/row outline-none", pinned && "bg-sidebar")}
    >
      <div
        style={{ paddingLeft: rowIndent(depth), minHeight: compact ? 44 : ROW_HEIGHT }}
        className={cn(
          "mx-ds-1 flex items-center gap-ds-2 rounded-ds-sm pr-ds-1 text-left text-ui select-none group-hover/row:bg-fill-hover group-focus-visible/row:ring-1 group-focus-visible/row:ring-focus group-focus-visible/row:ring-inset",
          usable && "cursor-pointer",
          flags & SELECTED && "bg-fill-hover",
          active && "bg-fill-active text-fg-primary group-hover/row:bg-fill-active",
          flags & CURSOR && flags & SELECTED && "text-fg-primary",
          flags & DROP && "bg-fill-active ring-1 ring-focus ring-inset",
        )}
      >
        <SidebarTooltip
          place="menu"
          content={
            usable
              ? path
              : `${path} — ${kind === "deleted" ? "deleted" : "open links or special files in a terminal"}`
          }
        >
          <div
            className={cn(
              "flex min-w-0 flex-1 items-center gap-ds-1",
              !usable && kind !== "deleted" && "opacity-40",
              name.startsWith(".") && "opacity-70",
            )}
          >
            {directory ? (
              <ChevronRight
                aria-hidden
                className={`size-ds-icon-xs shrink-0 text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
              />
            ) : (
              <span className="w-ds-icon-xs shrink-0" />
            )}
            {kind === "file" || kind === "deleted" ? (
              <FileTypeIcon path={baseName(path)} />
            ) : (
              <Icon aria-hidden className="size-ds-icon-lg shrink-0 text-fg-secondary" />
            )}
            <span className={cn("truncate", kind === "deleted" && "line-through opacity-70")}>
              {path === head
                ? name
                : name.split("/").map((part, index) => (
                    <span key={index}>
                      {index > 0 && <span className="text-fg-secondary"> / </span>}
                      {part}
                    </span>
                  ))}
            </span>
            {detail && (
              <span className="min-w-0 shrink-[4] truncate text-xs text-fg-secondary">
                {detail}
              </span>
            )}
          </div>
        </SidebarTooltip>
        {directory && (
          <SidebarTooltip place="title-bar" content={`Go into ${baseName(path)}`}>
            <button
              type="button"
              tabIndex={-1}
              data-row-action="enter"
              aria-label={`Go into ${baseName(path)}`}
              className={cn(HOVER_BUTTON, compact ? "hidden" : "hidden group-hover/row:flex")}
            >
              <ArrowRight className="size-ds-icon-sm" />
            </button>
          </SidebarTooltip>
        )}
        <button
          type="button"
          tabIndex={-1}
          data-row-action="menu"
          aria-label={`Actions for ${name}`}
          aria-haspopup="menu"
          className={cn(
            HOVER_BUTTON,
            compact
              ? "flex w-[44px]"
              : // Without a pointer to hover with, it is the only sign that a row has actions.
                "hidden group-hover/row:flex [@media(hover:none)]:flex [@media(hover:none)]:w-[44px]",
            !canCreate && !usable && "invisible",
          )}
        >
          <Ellipsis className="size-ds-icon-sm" />
        </button>
        {status && (
          <span
            aria-hidden
            className={cn(
              "min-w-[12px] shrink-0 text-center text-xs tabular-nums",
              change ? CHANGE[change].color : "text-status-warning",
            )}
          >
            {change ? CHANGE[change].letter : inside}
          </span>
        )}
      </div>
    </div>
  );
});
