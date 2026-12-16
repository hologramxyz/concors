import { undotted } from "@concors/client-core";
import { Activity, ChevronRight, ExternalLink, Square } from "lucide-react";
import type { MachineProcess } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { formatMemory } from "./usage-display";
import { Details } from "@/components/ui/details";

/** Keep the running list scannable; maintenance actions live behind a disclosure. */
export function ResourceProcessRow({
  item,
  compact = false,
  canStop,
  onPreview,
  onStop,
}: {
  item: MachineProcess;
  /**
   * A phone's narrow list: Preview joins Stop inside the row, so every row's readings line up
   * at its edge instead of shifting left where a preview button sits beside them.
   */
  compact?: boolean;
  canStop: boolean;
  onPreview: () => void;
  onStop: () => void;
}) {
  const Icon = item.previews.length ? ExternalLink : Activity;
  return (
    <li className="flex min-w-0 items-start gap-1 rounded-md hover:bg-muted/70">
      <Details className="group/process min-w-0 flex-1">
        <summary
          aria-label={`Details for ${undotted(item.name)} (PID ${item.pid})`}
          className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-md px-2 py-2 focus-visible:outline-1 focus-visible:outline-ring sm:min-h-9 [&::-webkit-details-marker]:hidden"
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-sm">{undotted(item.name)}</span>
          <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:flex sm:gap-3">
            <span className="block">
              {item.memoryBytes === null ? "—" : formatMemory(item.memoryBytes)} RAM
            </span>
            <span className="block sm:min-w-16">
              {item.cpuPercent === null ? "—" : `${item.cpuPercent.toFixed(1)}%`} CPU
            </span>
          </span>
          <span
            aria-label={item.state}
            className={`size-[5px] shrink-0 rounded-full ${item.state === "running" ? "bg-status-success-mark" : "bg-muted-foreground/50"}`}
          />
          <ChevronRight
            className="size-ds-icon-xs shrink-0 text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded/process:rotate-90 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </summary>
        <div
          className={`pr-2 pl-8 text-xs text-muted-foreground ${compact ? "space-y-1 pb-2" : "space-y-2 pb-3"}`}
        >
          <p>
            PID {item.pid}, {item.state}
          </p>
          {item.directory && <p className="break-all">{item.directory}</p>}
          {item.stopBlocked && <p>{item.stopBlocked}</p>}
          {/* On a phone the buttons' icons line up with the text above them. */}
          <div className={`flex flex-wrap gap-1 ${compact ? "-ml-2.5 pt-1" : ""}`}>
            {compact && item.previews.length > 0 && (
              <Button variant="ghost" size="md" onClick={onPreview}>
                <ExternalLink />
                Preview
              </Button>
            )}
            <Button
              variant="ghost"
              size="md"
              aria-label={`Stop ${undotted(item.name)} (PID ${item.pid})`}
              disabled={!!item.stopBlocked || !canStop}
              onClick={onStop}
            >
              <Square className="size-ds-icon-xs" />
              Stop
            </Button>
          </div>
        </div>
      </Details>
      {!compact && item.previews.length > 0 && (
        <Button variant="ghost" size="md" className="mt-1" onClick={onPreview}>
          <ExternalLink />
          Preview
        </Button>
      )}
    </li>
  );
}
