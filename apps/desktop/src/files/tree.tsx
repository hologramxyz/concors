import { EmptyState } from "@/components/ui/empty-state";
import { WindowControls } from "@/window/controls";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { useWindowChrome } from "@/window/context";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  Eye,
  EyeOff,
  File,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Link2,
  RefreshCw,
  X,
} from "lucide-react";
import type { FileEntry, WorkspaceProject } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Button } from "@/components/ui/button";
import { useFiles } from "./context";
import { CreateEntry } from "./create-entry";
import { FileTypeIcon } from "./file-type-icon";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useDirectory } from "./use-directory";

export function FileTree({
  project,
  open,
  onClose,
}: {
  project: WorkspaceProject;
  open: boolean;
  onClose(): void;
}) {
  const compact = useContext(CompactLayoutContext);
  const files = useFiles();
  const windowChrome = useWindowChrome();
  const connection = useContext(TerminalConnectionContext);
  const [generation, setGeneration] = useState(0);
  const refresh = () => {
    const workspace = connection?.workspace;
    if (workspace)
      files.directories.invalidate({
        machineId: workspace.machineId,
        epoch: workspace.epoch,
        projectId: project.id,
        directory: project.directory,
      });
    setGeneration((value) => value + 1);
  };
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState<"file" | "directory" | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(() => {
    try {
      return localStorage.getItem("concors.files.show-hidden") === "true";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("concors.files.show-hidden", String(showHidden));
    } catch {
      /* Keep the current preference when storage is unavailable. */
    }
  }, [showHidden]);
  const canCreate =
    connection?.state.status === "ready" &&
    connection.state.daemon.capabilities?.includes("project-file-create");
  const toggle = useCallback(
    (path: string) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      }),
    [],
  );
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && !compact)
      panel.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [open, compact]);
  return (
    <div
      ref={panel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className="flex h-full min-h-0 flex-col"
    >
      {!compact && (
        <div
          data-tauri-drag-region={windowChrome.enabled || windowChrome.inset ? "deep" : undefined}
          className={cn(
            "flex shrink-0 items-center gap-2 px-1 select-none",
            windowChrome.inset ? "mx-2 box-content h-11 pt-2" : "m-2 h-9",
          )}
        >
          <FolderOpen className="size-ds-icon-sm" />
          <h2 className="min-w-0 flex-1 truncate text-ui font-medium">Files</h2>
          <SidebarTooltip place="title-bar" content="Close files">
            <Button size="icon-sm" variant="ghost" aria-label="Close files" onClick={onClose}>
              <X className="size-ds-icon-sm" />
            </Button>
          </SidebarTooltip>
          <WindowControls />
        </div>
      )}
      <div
        role="group"
        aria-label="File actions"
        className="mx-2 flex shrink-0 items-center gap-1 border-b px-1 pb-2 text-muted-foreground"
      >
        <SidebarTooltip
          place="title-bar"
          disabled={!canCreate}
          content={canCreate ? "New file" : "Update or reconnect the machine to create files"}
        >
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="New file"
            disabled={!canCreate}
            onClick={() => setCreating("file")}
          >
            <FilePlus2 className="size-ds-icon-sm" />
          </Button>
        </SidebarTooltip>
        <SidebarTooltip
          place="title-bar"
          disabled={!canCreate}
          content={canCreate ? "New folder" : "Update or reconnect the machine to create folders"}
        >
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="New folder"
            disabled={!canCreate}
            onClick={() => setCreating("directory")}
          >
            <FolderPlus className="size-ds-icon-sm" />
          </Button>
        </SidebarTooltip>
        <SidebarTooltip
          place="title-bar"
          content={showHidden ? "Hide hidden files" : "Show hidden files"}
        >
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={showHidden ? "Hide hidden files" : "Show hidden files"}
            aria-pressed={showHidden}
            className={showHidden ? "bg-muted text-foreground" : undefined}
            onClick={() => setShowHidden((value) => !value)}
          >
            {showHidden ? (
              <Eye className="size-ds-icon-sm" />
            ) : (
              <EyeOff className="size-ds-icon-sm" />
            )}
          </Button>
        </SidebarTooltip>
        <SidebarTooltip place="title-bar" content="Refresh file tree">
          <Button size="icon-sm" variant="ghost" aria-label="Refresh file tree" onClick={refresh}>
            <RefreshCw className="size-ds-icon-sm" />
          </Button>
        </SidebarTooltip>
      </div>
      <div className="shrink-0 p-2">
        <Input
          aria-label="Filter loaded files"
          placeholder="Filter loaded files…"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="px-2 text-ui"
        />
      </div>
      {creating && (
        <CreateEntry
          key={creating}
          project={project}
          kind={creating}
          onCancel={() => {
            setCreating(null);
            panel.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
          }}
          onCreated={(entry) => {
            setCreating(null);
            setFilter("");
            if (entry.path.split("/").some((part) => part.startsWith("."))) setShowHidden(true);
            setExpanded((current) => {
              const next = new Set(current);
              const parts = entry.path.split("/");
              if (entry.kind === "file") parts.pop();
              while (parts.length) {
                next.add(parts.join("/"));
                parts.pop();
              }
              return next;
            });
            refresh();
            if (entry.kind === "file") {
              files.open(project, { path: entry.path });
              if (!compact && !files.sidebar.docked) onClose();
            } else
              panel.current
                ?.querySelector<HTMLInputElement>("input")
                ?.focus({ preventScroll: true });
          }}
        />
      )}
      <div
        data-file-directory
        className="min-h-0 flex-1 overflow-auto pb-3"
        aria-label={`${project.name} directory`}
      >
        <Directory
          project={project}
          path=""
          depth={0}
          filter={filter.toLowerCase()}
          showHidden={showHidden}
          expanded={expanded}
          onToggle={toggle}
          generation={generation}
          onOpen={(entry) => {
            files.open(project, { path: entry.path });
            if (!compact && !files.sidebar.docked) onClose();
          }}
        />
      </div>
    </div>
  );
}
function Directory({
  project,
  path,
  depth,
  filter,
  showHidden,
  expanded,
  onToggle,
  generation,
  onOpen,
}: {
  project: WorkspaceProject;
  path: string;
  depth: number;
  filter: string;
  showHidden: boolean;
  expanded: Set<string>;
  onToggle(path: string): void;
  generation: number;
  onOpen(entry: FileEntry): void;
}) {
  const { listing, error, pending, retry } = useDirectory(project, path, generation);
  const entries = listing?.entries;
  return (
    <ul
      aria-label={path || `${project.name} files`}
      aria-busy={pending}
      className="m-0 list-none p-0"
    >
      {error && (
        <li>
          <div role="alert" className="space-y-2 p-3 text-ui text-muted-foreground">
            {error}
            <Button variant="outline" onClick={retry}>
              Retry
            </Button>
          </div>
        </li>
      )}
      {entries
        ?.filter((entry) => showHidden || !entry.name.startsWith("."))
        .filter((entry) => entry.kind === "directory" || entry.name.toLowerCase().includes(filter))
        .map((entry) => {
          const directory = entry.kind === "directory",
            open = expanded.has(entry.path),
            supported = directory || entry.kind === "file";
          const Icon = directory
            ? open
              ? FolderOpen
              : Folder
            : entry.kind === "symlink"
              ? Link2
              : File;
          return (
            <li key={entry.path}>
              <SidebarTooltip
                place="menu"
                disabled={!supported}
                anchorClassName="flex w-full"
                content={
                  supported
                    ? entry.path
                    : `${entry.path} — open links or special files in a terminal`
                }
              >
                <button
                  type="button"
                  disabled={!supported}
                  aria-expanded={directory ? open : undefined}
                  onClick={() => (directory ? onToggle(entry.path) : onOpen(entry))}
                  className="flex w-full items-center gap-1.5 py-1.5 pr-3 text-left text-ui hover:bg-muted/70 focus-visible:bg-muted focus-visible:outline-none disabled:opacity-40"
                  style={{ paddingLeft: `${12 + Math.min(depth, 12) * 14}px` }}
                >
                  {directory ? (
                    <ChevronRight
                      className={`size-ds-icon-xs shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
                    />
                  ) : (
                    <span className="w-3 shrink-0" />
                  )}
                  {entry.kind === "file" ? (
                    <FileTypeIcon path={entry.name} />
                  ) : (
                    <Icon
                      aria-hidden="true"
                      className="size-[20px] shrink-0 text-muted-foreground"
                    />
                  )}
                  <span className="truncate">{entry.name}</span>
                </button>
              </SidebarTooltip>
              {directory && open && (
                <Directory
                  project={project}
                  path={entry.path}
                  depth={depth + 1}
                  filter={filter}
                  showHidden={showHidden}
                  expanded={expanded}
                  onToggle={onToggle}
                  generation={generation}
                  onOpen={onOpen}
                />
              )}
            </li>
          );
        })}
      {entries &&
        !entries.some(
          (entry) =>
            (showHidden || !entry.name.startsWith(".")) &&
            (entry.kind === "directory" || entry.name.toLowerCase().includes(filter)),
        ) && (
          <li>
            <EmptyState
              compact
              title={
                filter ? "No matching files" : entries.length ? "No visible files" : "Empty folder"
              }
            />
          </li>
        )}
      {listing?.truncated && (
        <li className="px-3 py-2 text-ui text-muted-foreground">
          Showing the first 2,000 entries. Browse this folder in a terminal to see all entries.
        </li>
      )}
    </ul>
  );
}
