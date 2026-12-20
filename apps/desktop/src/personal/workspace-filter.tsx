import { ChevronDown, Folder } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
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
  const machine = shown?.machine;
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
              <Button
                variant="outline"
                size="lg"
                aria-label={`Projects shown: ${label}`}
                className="min-w-0 shrink rounded-ds-sm"
              >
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
          className="w-max max-w-(--radix-dropdown-menu-content-available-width) min-w-(--radix-dropdown-menu-trigger-width)"
        >
          <DropdownMenuRadioGroup value={filter} onValueChange={onFilter}>
            <DropdownMenuRadioItem value={ALL_WORKSPACES}>All projects</DropdownMenuRadioItem>
            {workspaces.length > 0 && <DropdownMenuSeparator />}
            {workspaces.map((workspace) => (
              <DropdownMenuRadioItem key={workspace.id} value={workspace.id}>
                <span className="flex min-w-0 flex-col text-left wrap-anywhere">
                  <span>{workspace.name}</span>
                  {workspace.machine && (
                    <span className="text-xs text-fg-secondary">{workspace.machine}</span>
                  )}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
