import { useState } from "react";
import { Ellipsis, ListChecks, Paintbrush } from "lucide-react";
import { type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { supervisorPane } from "./pane";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useSupervisorIdentity } from "./supervisor-identity";
import { CustomizeSupervisorDialog, SupervisorMark } from "./supervisor-look";
import { needsYouLine } from "./needs-you-rows";
import { useNeedsYou } from "./use-overview";

/**
 * The Supervisor's sidebar row, under Overview's: its avatar and name (its chosen character and
 * name once customized), a spinner while it works, and at its right a "Needs you N" label in the
 * Needs you colour, hidden at 0, then its menu, whose Customize opens the customize dialog. The
 * row opens the Supervisor's page; the label opens the Needs you dialog on the first waiting item.
 */
export function SupervisorNav({
  workspace,
  selected,
  onClick,
  onNeedsYou,
}: {
  workspace: WorkspaceSnapshot | null;
  selected: boolean;
  onClick: () => void;
  onNeedsYou: () => void;
}) {
  const { name } = useSupervisorIdentity();
  const [customizing, setCustomizing] = useState(false);
  const sessionId = supervisorPane(workspace)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const count = useNeedsYou(workspace).length;
  const working = agent?.status === "working" || agent?.status === "starting";
  return (
    <div
      data-supervisor-nav=""
      className={cn(
        "group/row flex items-center gap-1 rounded-md pr-1.5 hover:bg-sidebar-accent/70",
        selected && "bg-sidebar-accent hover:bg-sidebar-accent",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        aria-current={selected ? "page" : undefined}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring",
          selected ? "text-sidebar-foreground" : "text-muted-foreground",
        )}
      >
        <SupervisorMark size={16} className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate text-left">{name}</span>
        {working && (
          <span
            role="img"
            aria-label="Working"
            className="flex size-4 shrink-0 items-center justify-center"
          >
            <AgentLoadingIcon className="size-3.5" />
          </span>
        )}
      </button>
      {count > 0 && <NeedsYouLabel count={count} onClick={onNeedsYou} />}
      <DropdownMenu>
        <SidebarTooltip content={`${name} options`}>
          <DropdownMenuTrigger
            aria-label={`Actions for ${name}`}
            className="mobile-tap-target flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-sidebar-foreground aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <Ellipsis className="size-4" />
          </DropdownMenuTrigger>
        </SidebarTooltip>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem onSelect={() => setCustomizing(true)}>
            <Paintbrush /> Customize
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {customizing && <CustomizeSupervisorDialog onClose={() => setCustomizing(false)} />}
    </div>
  );
}

/**
 * "Needs you N" in the Needs you colour, as the count's pill: on the Supervisor's sidebar row and
 * under its name on its page. It opens the Needs you dialog on the first waiting item.
 */
export function NeedsYouLabel({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      data-needs-you-label=""
      onClick={onClick}
      aria-label={`Needs you ${count}, review`}
      className="mobile-hit-area shrink-0 rounded-full bg-warning px-2 text-[11px] leading-5 font-medium text-warning-foreground tabular-nums outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
    >
      Needs you {count}
    </button>
  );
}

/**
 * Overview's sidebar row, first in the list: its name, and on a phone what needs the person counted
 * in the Needs you colour, as the board's Needs you column counts it.
 */
export function OverviewNav({
  workspace,
  selected,
  onClick,
  count: counted = true,
}: {
  workspace: WorkspaceSnapshot | null;
  selected: boolean;
  onClick: () => void;
  /** Whether it counts what needs the person: on a desktop the Supervisor's row does instead. */
  count?: boolean;
}) {
  const waiting = useNeedsYou(workspace).length;
  const count = counted ? waiting : 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={count ? `Overview, ${needsYouLine(count)}` : "Overview"}
      aria-current={selected ? "page" : undefined}
      data-overview-nav=""
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-2 text-ui hover:bg-sidebar-accent/70",
        selected
          ? "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent"
          : "text-muted-foreground",
      )}
    >
      <ListChecks className="size-4 shrink-0" aria-hidden="true" />
      <span className="flex-1 text-left">Overview</span>
      {count > 0 && <NeedsYouCount count={count} />}
    </button>
  );
}

/** What needs the person, as a count in the Needs you colour, readable in either theme. */
export function NeedsYouCount({ count }: { count: number }) {
  return (
    <span
      data-needs-you-count=""
      className="shrink-0 rounded-full bg-warning px-1.5 text-[11px] leading-4 font-medium text-warning-foreground tabular-nums"
    >
      {count}
    </span>
  );
}
