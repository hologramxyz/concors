import { Fragment } from "react";
import { ChevronDown, Folder } from "lucide-react";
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
  return (
    <div data-tauri-drag-region="false" className="flex min-w-0 items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            title={shown?.machine ? [name, shown.machine].join(" / ") : name}
            variant="outline"
            size="lg"
            className="max-w-[min(31vw,14rem)] min-w-0 shrink rounded-ds-sm"
          >
            <span className="sr-only">Projects shown: </span>
            <Folder aria-hidden="true" />
            <span className="min-w-0 truncate">{name}</span>
            {ambiguous && shown.machine && (
              <span className="min-w-0 shrink truncate text-fg-secondary">{shown.machine}</span>
            )}
            <ChevronDown aria-hidden="true" className="text-fg-secondary" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max max-w-[calc(100vw-16px)] min-w-48">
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
                    <span className="truncate">{project.name}</span>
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
