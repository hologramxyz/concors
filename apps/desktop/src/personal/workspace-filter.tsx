import { ChevronDown, Folder } from "lucide-react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const ALL_WORKSPACES = "all";

export function WorkspaceFilter({
  workspaces,
  filter,
  onFilter,
}: {
  /** With the machine each is on, when there is more than one. */
  workspaces: readonly { id: string; name: string; machine?: string | undefined }[];
  /** A workspace's ID, or `ALL_WORKSPACES`. */
  filter: string;
  onFilter: (filter: string) => void;
}) {
  const shown = workspaces.find((workspace) => workspace.id === filter);
  const name = shown?.name ?? "All projects";
  const ambiguous = shown && workspaces.some((w) => w.name === name && w.id !== shown.id);
  const groups = new Map<string | undefined, (typeof workspaces)[number][]>();
  for (const workspace of workspaces) {
    const group = groups.get(workspace.machine) ?? [];
    group.push(workspace);
    groups.set(workspace.machine, group);
  }
  const machine = ambiguous ? shown.machine : undefined;
  const label = machine ? `${name}, ${machine}` : name;
  const projectRef = useRef<HTMLSpanElement>(null);
  const machineRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  useLayoutEffect(() => {
    const labels = [projectRef.current, machineRef.current].filter((node) => node !== null);
    const check = () => setTruncated(labels.some((node) => node.scrollWidth > node.clientWidth));
    check();
    const observer = new ResizeObserver(check);
    labels.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [name, machine]);

  return (
    <div data-tauri-drag-region="false" className="flex max-w-[48ch] min-w-0 items-center">
      <DropdownMenu
        open={menuOpen}
        onOpenChange={(next) => {
          setMenuOpen(next);
          if (next) setTooltipOpen(false);
        }}
      >
        <Tooltip
          open={truncated && !menuOpen && tooltipOpen}
          onOpenChange={setTooltipOpen}
          delayDuration={600}
        >
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="lg" className="min-w-0 shrink rounded-ds-sm">
                <span className="sr-only">Projects shown: </span>
                <Folder aria-hidden="true" />
                <span className="grid min-w-0 auto-cols-fr grid-flow-col grid-cols-[minmax(0,max-content)] items-baseline gap-ds-2">
                  <span ref={projectRef} className="min-w-0 truncate">
                    {name}
                  </span>
                  {machine && (
                    <span ref={machineRef} className="min-w-0 truncate text-xs text-fg-secondary">
                      {machine}
                    </span>
                  )}
                </span>
                <ChevronDown aria-hidden="true" className="text-fg-secondary" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="wrap-anywhere">
            {label}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          className="w-max max-w-(--radix-dropdown-menu-content-available-width) min-w-[max(12rem,var(--radix-dropdown-menu-trigger-width))]"
        >
          <DropdownMenuRadioGroup value={filter} onValueChange={onFilter}>
            <DropdownMenuRadioItem value={ALL_WORKSPACES}>All projects</DropdownMenuRadioItem>
            {[...groups].map(([machine, projects]) => (
              <Fragment key={machine}>
                <DropdownMenuSeparator />
                {machine && (
                  <DropdownMenuLabel className="truncate text-xs text-fg-secondary">
                    {machine}
                  </DropdownMenuLabel>
                )}
                {projects.map((project) => (
                  <DropdownMenuRadioItem
                    key={project.id}
                    value={project.id}
                    textValue={project.name}
                  >
                    <span className="min-w-0 wrap-anywhere">{project.name}</span>
                    {machine && <span className="sr-only">{machine}</span>}
                  </DropdownMenuRadioItem>
                ))}
              </Fragment>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
