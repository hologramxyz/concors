import { ChevronDown, Folder } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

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
  return (
    <div data-tauri-drag-region="false" className="flex min-w-0 items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="lg"
            aria-label={`Projects shown: ${name}${shown?.machine ? `, ${shown.machine}` : ""}`}
            className="max-w-[min(31vw,14rem)] min-w-0 shrink rounded-ds-sm"
          >
            <Folder aria-hidden="true" />
            <span className="min-w-0 truncate">{name}</span>
            {shown?.machine && (
              <span className="min-w-0 truncate text-fg-secondary">{shown.machine}</span>
            )}
            <ChevronDown aria-hidden="true" className="text-fg-secondary" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max max-w-[calc(100vw-16px)] min-w-48">
          <DropdownMenuRadioGroup value={filter} onValueChange={onFilter}>
            <DropdownMenuRadioItem value={ALL_WORKSPACES}>All projects</DropdownMenuRadioItem>
            {workspaces.length > 0 && <DropdownMenuSeparator />}
            {workspaces.map((workspace) => (
              <DropdownMenuRadioItem key={workspace.id} value={workspace.id}>
                <span className="truncate">{workspace.name}</span>
                {workspace.machine && (
                  <span className="ml-auto truncate pl-ds-3 text-xs text-fg-secondary">
                    {workspace.machine}
                  </span>
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
