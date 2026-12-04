import { useRef } from "react";
import { ChevronDown, Columns3, Folder, List } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ALL_WORKSPACES, type OverviewView } from "./overview-prefs";

/**
 * Overview's top row: which workspaces it shows ("In: All workspaces") at its left, and, on a
 * desktop, List or Board at its right end, as the Pull requests page switches states.
 */
export function OverviewToolbar({
  workspaces,
  filter,
  onFilter,
  view,
  onView,
}: {
  workspaces: readonly { id: string; name: string }[];
  /** A workspace's ID, or `ALL_WORKSPACES`. */
  filter: string;
  onFilter: (filter: string) => void;
  /** Absent on a phone, which has the list only. */
  view?: OverviewView | undefined;
  onView?: ((view: OverviewView) => void) | undefined;
}) {
  const name = workspaces.find((workspace) => workspace.id === filter)?.name ?? "All workspaces";
  return (
    <div data-overview-toolbar="" className="flex min-w-0 items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            aria-label={`Workspaces shown: ${name}`}
            className="min-w-0 shrink"
          >
            <Folder aria-hidden="true" />
            <span className="min-w-0 truncate">In: {name}</span>
            <ChevronDown aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-max max-w-[calc(100vw-16px)] min-w-48">
          <DropdownMenuRadioGroup value={filter} onValueChange={onFilter}>
            <DropdownMenuRadioItem value={ALL_WORKSPACES}>All workspaces</DropdownMenuRadioItem>
            {workspaces.length > 0 && <DropdownMenuSeparator />}
            {workspaces.map((workspace) => (
              <DropdownMenuRadioItem key={workspace.id} value={workspace.id}>
                <span className="truncate">{workspace.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* At the row's right end; the filter keeps the left. */}
      {view && onView && <ViewSwitch view={view} onChange={onView} />}
    </div>
  );
}

/** List or Board: a two-part switch, the current view selected, its ring only for the keyboard. */
function ViewSwitch({
  view,
  onChange,
}: {
  view: OverviewView;
  onChange: (view: OverviewView) => void;
}) {
  const tab = (selected: boolean) =>
    cn(
      "mobile-hit-area flex h-7 items-center gap-1.5 rounded-md px-2.5 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring",
      selected
        ? "bg-background text-foreground shadow-xs"
        : "text-muted-foreground hover:text-foreground",
    );
  // Pressed any other way than Enter or Space, its focus counts as the pointer's, so no ring.
  const keyed = useRef(false);
  const press = (next: OverviewView) => ({
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") keyed.current = true;
    },
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!keyed.current) event.currentTarget.setAttribute("data-pointer-focus", "");
      keyed.current = false;
      onChange(next);
    },
  });
  return (
    <div
      role="tablist"
      aria-label="Overview view"
      data-overview-switch=""
      className="ml-auto inline-flex shrink-0 rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
    >
      <button
        type="button"
        role="tab"
        aria-selected={view === "list"}
        {...press("list")}
        className={tab(view === "list")}
      >
        <List className="size-3.5" aria-hidden="true" />
        List
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={view === "board"}
        {...press("board")}
        className={tab(view === "board")}
      >
        <Columns3 className="size-3.5" aria-hidden="true" />
        Board
      </button>
    </div>
  );
}
