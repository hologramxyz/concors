import { useContext, useRef, useState } from "react";
import { Ellipsis, FolderX, Pencil, Plus, SquareTerminal, Trash2 } from "lucide-react";
import { cn } from "cn";
import {
  PROJECT_CLOSE_CAPABILITY,
  type PaneProfile,
  type WorkspaceOperation,
  type WorkspaceProject,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { BackgroundTerminalsContext, backgroundTerminals } from "@/terminal/background-terminals";
import { useTerminalSessions } from "@/terminal/use-terminal-sessions";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { NewTabItems } from "./new-tab-menu";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { CompactLayoutContext } from "@/components/compact-layout";
import { RowMenuItem, RowMenuSheet } from "@/components/row-menu-sheet";

export interface ProjectNewTab {
  create: (profile: PaneProfile, terminalProfileId?: string) => void;
  resume: () => void;
  /** The project is on screen, so the shortcuts shown beside the options act on it. */
  shortcuts: boolean;
}

export function ProjectActions({
  project,
  canEdit,
  execute,
  renaming,
  onRename,
  onNewTab,
  newTab,
  menuAt = null,
  onMenuClose,
  onCloseAutoFocus,
}: {
  project: WorkspaceProject;
  canEdit: boolean;
  execute: (operation: WorkspaceOperation) => Promise<void>;
  /** The row is editing the name in place of its button. */
  renaming: boolean;
  /** Absent when the workspace cannot be renamed right now; the item is then disabled. */
  onRename: (() => void) | undefined;
  /** Opens the phone's New tab sheet in this workspace; only a phone's sheet offers it. */
  onNewTab?: (() => void) | undefined;
  /** Desktop's New tab submenu, with the options "+" has; absent where it is not offered. */
  newTab?: ProjectNewTab | undefined;
  /** Where in the row it was right-clicked, while that menu is open. */
  menuAt?: { x: number; y: number } | null;
  onMenuClose?: () => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const menuTransfersFocus = useRef(false);
  // Kept while the menu eases out, so it does not jump to the row's corner on its way.
  const [anchor, setAnchor] = useState(menuAt);
  if (menuAt && menuAt !== anchor) setAnchor(menuAt);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Closing keeps the workspace's chats and tabs for when its folder is opened again. Older daemons
  // can only remove it, so they keep the old wording and the destructive style.
  const connection = useContext(TerminalConnectionContext);
  const keeps =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(PROJECT_CLOSE_CAPABILITY);
  const terminals = useTerminalSessions();
  const background = useContext(BackgroundTerminalsContext);
  // An idle CLI has no sidebar row. It must still be possible to reopen or stop it.
  const manage =
    background && backgroundTerminals({ projects: [project] }, terminals).length
      ? background.manage
      : undefined;
  // Shown in its tabs or running in the background, every one stops with the workspace.
  const running = terminals.filter(
    (terminal) =>
      terminal.projectId === project.id &&
      (terminal.status === "running" || terminal.status === "starting"),
  ).length;
  const phone = useContext(CompactLayoutContext);
  const triggerClass = cn(
    "mobile-tap-target flex items-center justify-center rounded p-1 text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 hover:text-sidebar-foreground aria-expanded:opacity-100 [@media(hover:none)]:opacity-100",
    // Kept mounted while renaming so closing the menu can hand focus to the input.
    renaming && "invisible",
  );
  const confirm = () => {
    setError(null);
    setConfirming(true);
  };
  const closeAutoFocus = (event: Event) => {
    // The new tab, or the dialog that resumes one, takes the focus.
    if (menuTransfersFocus.current) event.preventDefault();
    menuTransfersFocus.current = false;
    onCloseAutoFocus(event);
  };
  // The same menu from the "…" and from a right-click on the row.
  const items = (
    <>
      {newTab && (
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger
              disabled={!canEdit || project.tabs.length >= 32}
              className="data-disabled:pointer-events-none data-disabled:opacity-50"
            >
              <Plus /> New tab
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-(--radix-dropdown-menu-content-available-height) max-w-72 min-w-56 overflow-y-auto">
              <NewTabItems
                shortcuts={newTab.shortcuts}
                onCreate={(profile, terminalProfileId) => {
                  menuTransfersFocus.current = true;
                  newTab.create(profile, terminalProfileId);
                }}
                onResume={() => {
                  menuTransfersFocus.current = true;
                  newTab.resume();
                }}
              />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
        </>
      )}
      {manage && (
        <DropdownMenuItem disabled={!canEdit} onSelect={manage}>
          <SquareTerminal /> Background terminals
        </DropdownMenuItem>
      )}
      <DropdownMenuItem disabled={!onRename} onSelect={() => onRename?.()}>
        <Pencil /> Rename project
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={!canEdit}
        variant={keeps ? "default" : "destructive"}
        onSelect={confirm}
      >
        {keeps ? <FolderX /> : <Trash2 />} Close project
      </DropdownMenuItem>
    </>
  );
  return (
    <>
      {phone ? (
        // A phone opens row menus as sheets; each item runs once the sheet has gone.
        <RowMenuSheet
          label={`Actions for ${project.name}`}
          title={project.name}
          className={triggerClass}
          icon={<Ellipsis className="size-ds-icon-sm" />}
        >
          {onNewTab && (
            <RowMenuItem icon={<Plus />} disabled={!canEdit} onSelect={onNewTab}>
              New tab
            </RowMenuItem>
          )}
          {manage && (
            <RowMenuItem icon={<SquareTerminal />} disabled={!canEdit} onSelect={manage}>
              Background terminals
            </RowMenuItem>
          )}
          <RowMenuItem icon={<Pencil />} disabled={!onRename} onSelect={() => onRename?.()}>
            Rename project
          </RowMenuItem>
          <RowMenuItem
            icon={keeps ? <FolderX /> : <Trash2 />}
            disabled={!canEdit}
            destructive={!keeps}
            onSelect={confirm}
          >
            Close project
          </RowMenuItem>
        </RowMenuSheet>
      ) : (
        <>
          <DropdownMenu>
            <SidebarTooltip content="Project options">
              <DropdownMenuTrigger
                aria-label={`Actions for ${project.name}`}
                className={triggerClass}
              >
                <Ellipsis className="size-ds-icon-sm" />
              </DropdownMenuTrigger>
            </SidebarTooltip>
            <DropdownMenuContent align="start" className="w-56" onCloseAutoFocus={closeAutoFocus}>
              {items}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu open={!!menuAt} onOpenChange={(open) => !open && onMenuClose?.()}>
            {/* Nothing to see or press: it holds the right-click menu to where the pointer was. */}
            <DropdownMenuTrigger asChild>
              <span
                aria-hidden="true"
                tabIndex={-1}
                className="pointer-events-none absolute size-0"
                style={anchor ? { left: anchor.x, top: anchor.y } : undefined}
              />
            </DropdownMenuTrigger>
            {/* Beside the pointer, not under it, so letting the button go does not choose an item. */}
            <DropdownMenuContent
              aria-label={`Actions for ${project.name}`}
              side="right"
              align="start"
              sideOffset={2}
              className="w-56"
              onCloseAutoFocus={closeAutoFocus}
            >
              {items}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
      <Dialog
        open={confirming}
        onOpenChange={(open) => {
          if (!pending) setConfirming(open);
        }}
      >
        <DialogContent
          showCloseButton={!pending}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById(`cancel-remove-${project.id}`)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Close “{project.name}”?</DialogTitle>
            {keeps ? (
              <DialogDescription>
                Its chats are kept. Reopen it from the + menu.
                {running > 0 && (
                  <span className="mt-1 block">
                    {running === 1
                      ? "1 running terminal will be stopped."
                      : `${running} running terminals will be stopped.`}
                  </span>
                )}
              </DialogDescription>
            ) : (
              <DialogDescription>
                This closes the project and its tabs on all connected devices. Files and running
                sessions are kept.
              </DialogDescription>
            )}
          </DialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              id={`cancel-remove-${project.id}`}
              variant="outline"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
            <Button
              variant={keeps ? "default" : "destructive"}
              disabled={!canEdit || pending}
              onClick={() => {
                setPending(true);
                setError(null);
                void execute({
                  kind: keeps ? "project.close" : "project.remove",
                  projectId: project.id,
                  expectedVersion: project.version,
                })
                  .then(() => setConfirming(false))
                  .catch((cause: unknown) =>
                    setError(cause instanceof Error ? cause.message : "Could not close project"),
                  )
                  .finally(() => setPending(false));
              }}
            >
              {pending ? "Closing…" : "Close project"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
