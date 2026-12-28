import { Folder, FolderOpen, GitBranch, Plus } from "lucide-react";
import { MenuShortcutKeys } from "@/shortcuts/shortcut-keys";
import { useContext, useRef, useState } from "react";
import type { RecentlyClosed } from "./closed-workspaces";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useHomePath } from "./home-path";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function NewWorkspaceMenu({
  disabled,
  onNew,
  onOpen,
  closed = [],
  onReopen,
  rail = false,
  open: shown,
  onOpenChange,
}: {
  disabled: boolean;
  onNew: () => void;
  onOpen: (mode: "open" | "clone", trigger?: HTMLElement | null) => void;
  /** Recently closed workspaces, listed below the rest for one-click reopening. */
  closed?: readonly RecentlyClosed[];
  onReopen?: (projectId: string) => void;
  rail?: boolean;
  /** The phone's sheet, for its workspace switcher to open from elsewhere. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const recent = onReopen ? closed : [];
  const compact = useContext(CompactLayoutContext);
  const [own, setOwn] = useState(false);
  const open = shown ?? own;
  const setOpen = onOpenChange ?? setOwn;
  const homePath = useHomePath();
  const trigger = useRef<HTMLButtonElement>(null);
  if (compact)
    return (
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger className="mobile-icon" aria-label="Open project menu" disabled={disabled}>
          <Plus />
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open project</DialogTitle>
            <DialogDescription className="sr-only">
              Work with folders on the selected machine.
            </DialogDescription>
          </DialogHeader>
          <div className="mobile-account-actions">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onNew();
              }}
            >
              <Plus />
              New project
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpen("open");
              }}
            >
              <FolderOpen />
              Open folder
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpen("clone");
              }}
            >
              <GitBranch />
              Clone repository
            </button>
            {recent.length > 0 && (
              <div className="mobile-select-label border-t">Recently closed</div>
            )}
            {recent.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  onReopen?.(project.id);
                }}
              >
                <Folder />
                {project.name}
                {project.clashes && (
                  <span className="truncate text-muted-foreground">
                    {homePath(project.directory)}
                  </span>
                )}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    );
  return (
    <div className="flex items-center">
      <DropdownMenu>
        <SidebarTooltip content="New project or open folder">
          <DropdownMenuTrigger
            ref={trigger}
            aria-label="Open project menu"
            data-steady-while-creating
            disabled={disabled}
            className={`rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground disabled:opacity-40 ${rail ? "sidebar-rail-control" : "mr-ds-1 inline-flex size-(--ds-size-control-sm) items-center justify-center"}`}
          >
            <Plus className="size-ds-icon-sm" />
          </DropdownMenuTrigger>
        </SidebarTooltip>
        <DropdownMenuContent
          align="end"
          className="w-max max-w-[min(24rem,calc(100vw-16px))] min-w-52"
          collisionPadding={8}
        >
          <DropdownMenuItem onSelect={onNew}>
            <Plus />
            <span className="whitespace-nowrap">New project</span>
            <MenuShortcutKeys id="new-project" />
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onOpen("open", trigger.current)}>
            <FolderOpen />
            Open folder
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onOpen("clone", trigger.current)}>
            <GitBranch />
            Clone repository
          </DropdownMenuItem>
          {recent.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Recently closed</DropdownMenuLabel>
            </>
          )}
          {recent.map((project) => (
            <SidebarTooltip key={project.id} place="menu" content={homePath(project.directory)}>
              <DropdownMenuItem onSelect={() => onReopen?.(project.id)}>
                <Folder />
                <span className="truncate">{project.name}</span>
              </DropdownMenuItem>
            </SidebarTooltip>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
