import { useContext, useState } from "react";
import { Ellipsis, ListChecks, Paintbrush } from "lucide-react";
import { type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { supervisorPane } from "./pane";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { canSaveSupervisorLook, useSupervisorName } from "./supervisor-identity";
import { CustomizeSupervisorDialog, SupervisorMark } from "./supervisor-look";
import { needsYouLine } from "./needs-you-rows";
import { useNeedsYou } from "./use-overview";

/** The Supervisor's character on its sidebar row: the prototype's row size. */
const ROW_MARK = 36;

/**
 * The Supervisor's sidebar row, under Overview's: its character and name, a spinner while it works,
 * and under the name a "Needs you N" label in the Needs you colour, left out at 0 so the row is one
 * line. The name wraps rather than being cut. The row opens the Supervisor's page; the label opens
 * the Needs you dialog on the first waiting item; its menu, at the top right, customizes it.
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
  const name = useSupervisorName();
  const sessionId = supervisorPane(workspace)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const count = useNeedsYou(workspace).length;
  const working = agent?.status === "working" || agent?.status === "starting";
  // Its menu customizes it, where this machine's daemon keeps its name and look.
  const customizable = canSaveSupervisorLook(useContext(TerminalConnectionContext));
  const [customizing, setCustomizing] = useState(false);
  return (
    <div
      data-supervisor-nav=""
      className={cn(
        "group/row relative rounded-md hover:bg-sidebar-accent/70",
        selected && "bg-sidebar-accent hover:bg-sidebar-accent",
      )}
    >
      {/* The whole row opens the page; its label and menu take their own clicks above it. */}
      <button
        type="button"
        onClick={onClick}
        aria-label={name}
        aria-current={selected ? "page" : undefined}
        className="absolute inset-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div
        className={cn(
          "pointer-events-none relative flex min-w-0 items-center gap-2 px-2 py-2 text-ui",
          // Room for its menu at the top right, so the name wraps before it.
          customizable && "pr-8",
          selected ? "text-sidebar-foreground" : "text-muted-foreground",
        )}
      >
        {/* Its character, still, centred on the row, at the prototype's row size. */}
        <SupervisorMark size={ROW_MARK} />
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <span className="flex w-full min-w-0 items-start gap-2">
            <span data-supervisor-nav-name="" className="min-w-0 flex-1 text-left break-words">
              {name}
            </span>
            {working && (
              <span role="img" aria-label="Working" className="flex h-lh shrink-0 items-center">
                <AgentLoadingIcon className="size-3.5" />
              </span>
            )}
          </span>
          {count > 0 && (
            <span className="pointer-events-auto flex">
              <NeedsYouLabel count={count} onClick={onNeedsYou} />
            </span>
          )}
        </div>
      </div>
      {customizable && (
        <DropdownMenu>
          <SidebarTooltip content={`${name} options`}>
            <DropdownMenuTrigger
              aria-label={`Actions for ${name}`}
              className="mobile-tap-target absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded text-muted-foreground opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-sidebar-foreground aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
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
      )}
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
