import { ListChecks } from "lucide-react";
import { type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { ControlTooltip } from "@/agents/control-tooltip";
import { supervisorPane } from "./pane";
import { BotIcon } from "./bot-icon";
import { needsYouLine } from "./needs-you-rows";
import { useNeedsYou } from "./use-overview";

/**
 * The Supervisor's sidebar row, under Overview's, on one line: its avatar and name, a spinner while
 * it works, and at the right end what needs the person, counted in the circle beside Overview's
 * Needs you group, left out at 0. The name wraps rather than being cut. The row opens the
 * Supervisor's page; the circle opens the Needs you dialog on the first waiting item.
 */
export function SupervisorNav({
  workspace,
  selected,
  onClick,
  onNeedsYou,
  name = "Supervisor",
}: {
  workspace: WorkspaceSnapshot | null;
  selected: boolean;
  onClick: () => void;
  onNeedsYou: () => void;
  name?: string;
}) {
  const sessionId = supervisorPane(workspace)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const count = useNeedsYou(workspace).length;
  const working = agent?.status === "working" || agent?.status === "starting";
  return (
    <div
      data-supervisor-nav=""
      className={cn(
        "flex items-start rounded-md hover:bg-sidebar-accent/70",
        selected && "bg-sidebar-accent hover:bg-sidebar-accent",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        aria-current={selected ? "page" : undefined}
        className={cn(
          "flex min-w-0 flex-1 items-start gap-2 rounded-md py-2 pl-2 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring",
          count > 0 ? "pr-1" : "pr-2",
          selected ? "text-sidebar-foreground" : "text-muted-foreground",
        )}
      >
        <span className="flex h-lh shrink-0 items-center">
          <BotIcon shape="supervisor" className="size-4" aria-hidden="true" />
        </span>
        <span data-supervisor-nav-name="" className="min-w-0 flex-1 text-left break-words">
          {name}
        </span>
        {working && (
          <span role="img" aria-label="Working" className="flex h-lh shrink-0 items-center">
            <AgentLoadingIcon className="size-3.5" />
          </span>
        )}
      </button>
      {count > 0 && (
        <ControlTooltip text={`Needs you ${count}`}>
          <button
            type="button"
            data-needs-you-circle=""
            onClick={onNeedsYou}
            aria-label={`Needs you ${count}`}
            className="mobile-hit-area mt-2 mr-2 flex h-lh shrink-0 items-center rounded-full text-ui outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <NeedsYouCount count={count} />
          </button>
        </ControlTooltip>
      )}
    </div>
  );
}

/**
 * "Needs you N" in the Needs you colour, as the count's pill, under the Supervisor on its page. It
 * opens the Needs you dialog on the first waiting item.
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
