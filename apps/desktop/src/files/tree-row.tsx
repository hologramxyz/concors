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
  modified: { letter: "M", label: "Modified", color: "text-amber-600 dark:text-amber-400" },
  added: { letter: "A", label: "Added", color: "text-emerald-600 dark:text-emerald-400" },
  deleted: { letter: "D", label: "Deleted", color: "text-destructive" },
  conflicted: { letter: "!", label: "Has conflicts", color: "text-destructive" },
};
const HOVER_BUTTON =
  "size-[22px] shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-foreground/10 hover:text-foreground";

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
          "flex items-center gap-1.5 pr-2 text-left text-ui select-none group-hover/row:bg-foreground/5 group-focus-visible/row:ring-1 group-focus-visible/row:ring-ring group-focus-visible/row:ring-inset",
          usable && "cursor-pointer",
          flags & SELECTED && "bg-foreground/6",
          active && "bg-foreground/10 text-foreground group-hover/row:bg-foreground/10",
          flags & CURSOR && flags & SELECTED && "text-foreground",
          flags & DROP && "bg-primary/15 ring-1 ring-primary ring-inset",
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
              "flex min-w-0 flex-1 items-center gap-1.5",
              !usable && kind !== "deleted" && "opacity-40",
              name.startsWith(".") && "opacity-70",
            )}
          >
            {directory ? (
              <ChevronRight
                aria-hidden
                className={`size-3 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
              />
            ) : (
              <span className="w-3 shrink-0" />
            )}
            {kind === "file" || kind === "deleted" ? (
              <FileTypeIcon path={baseName(path)} />
            ) : (
              <Icon aria-hidden className="size-[20px] shrink-0 text-muted-foreground" />
            )}
            <span className={cn("truncate", kind === "deleted" && "line-through opacity-70")}>
              {path === head
                ? name
                : name.split("/").map((part, index) => (
                    <span key={index}>
                      {index > 0 && <span className="text-muted-foreground"> / </span>}
                      {part}
                    </span>
                  ))}
            </span>
            {detail && (
              <span className="min-w-0 shrink-[4] truncate text-xs text-muted-foreground">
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
              <ArrowRight className="size-3.5" />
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
          <Ellipsis className="size-3.5" />
        </button>
        {status && (
          <span
            aria-hidden
            className={cn(
              "min-w-[12px] shrink-0 text-center text-xs tabular-nums",
              change ? CHANGE[change].color : "text-amber-600 dark:text-amber-400",
            )}
          >
            {change ? CHANGE[change].letter : inside}
          </span>
        )}
      </div>
    </div>
  );
});
