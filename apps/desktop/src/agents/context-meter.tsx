// DOM adaptation of Paseo components/context-window-meter.tsx; Apache-2.0.
// Copyright (c) 2025-present Mohamed Boudra. See third-party/paseo-LICENSE.
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useContext, useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "cn";
import type { AgentInfo } from "@concors/protocol";
import type { NativeUsageWindow } from "@concors/client-core";
import { ComposerSurfaceContext } from "./composer-expansion";
import { usageView } from "./context-window";
import { usePlanUsage } from "./use-plan-usage";
import { ControlTooltip } from "./control-tooltip";
import { Progress } from "@/components/ui/progress";

/** The ring's 1.5px stroke on the 24 grid at 14px. */
const METER_STROKE = (24 * 1.5) / 14;

/**
 * The composer's context ring, and behind it what is left of the provider's plan.
 *
 * The ring is this conversation; the bars are the account the provider bills, which several
 * conversations share. Both are only ever what a provider reports: a provider that says nothing
 * shows nothing rather than an empty ring.
 */
export function ContextMeter({ agent }: { agent: AgentInfo }) {
  const composerSurface = useContext(ComposerSurfaceContext);
  const plans = usePlanUsage(agent.provider);
  const [open, setOpen] = useState(false),
    [quiet, setQuiet] = useState(false);
  const view = usageView(agent, plans);
  if (!view) return null;
  const { context, plan } = view;
  const percent = context.percent;
  const refresh = (force = false) => plans.refresh(agent.id, force);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) refresh();
        else setQuiet(true);
      }}
    >
      <ControlTooltip
        text={percent === null ? "Context usage pending" : `${Math.round(percent)}% context used`}
        hidden={open || quiet}
      >
        <PopoverTrigger
          type="button"
          aria-label="Context window"
          className="agent-control"
          onPointerEnter={() => setQuiet(false)}
          onBlur={() => setQuiet(false)}
        >
          {/* On the icon system's 24 grid, 14px: the ring's 1.5px stroke is 24 × 1.5 / 14 units. */}
          <svg
            aria-hidden="true"
            data-context-ring=""
            viewBox="0 0 24 24"
            className={cn(
              "size-ds-icon-sm -rotate-90",
              context.tone === "danger" && "text-status-danger",
              context.tone === "warning" && "text-status-warning",
            )}
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke="currentColor"
              strokeWidth={METER_STROKE}
              opacity="0.2"
            />
            {percent !== null && (
              <circle
                cx="12"
                cy="12"
                r="9"
                fill="none"
                stroke="currentColor"
                strokeWidth={METER_STROKE}
                strokeDasharray={Math.PI * 18}
                strokeDashoffset={Math.PI * 18 * (1 - percent / 100)}
              />
            )}
          </svg>
          <span className="sr-only">
            {percent === null ? "Usage pending" : `${Math.round(percent)}% context`}
          </span>
        </PopoverTrigger>
      </ControlTooltip>
      <PopoverContent
        data-composer-surface={composerSurface}
        side="top"
        align="end"
        className="w-80"
      >
        <section aria-label="Context window">
          <p className="font-medium">Context window</p>
          <p className="mt-ds-2 text-fg-secondary">{context.summary}</p>
          {context.detail && <p className="mt-ds-1 text-xs text-fg-secondary">{context.detail}</p>}
        </section>
        {plan && (
          <section aria-label="Plan usage" className="mt-ds-section">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">
                Plan usage
                {plan.label && (
                  <span className="ml-ds-2 text-xs font-normal text-fg-secondary">
                    {plan.label}
                  </span>
                )}
              </p>
              <ControlTooltip text="Refresh plan usage">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Refresh plan usage"
                  disabled={plan.loading}
                  onClick={() => refresh(true)}
                  className="text-fg-secondary hover:text-fg-primary"
                >
                  <RefreshCw className={cn("size-ds-icon-xs", plan.loading && "animate-spin")} />
                </Button>
              </ControlTooltip>
            </div>
            {plan.error && (
              <p role="alert" className="mt-ds-2 text-xs text-status-danger">
                {plan.error}
              </p>
            )}
            {plan.windows.length ? (
              <ul className="mt-ds-2 space-y-ds-3">
                {plan.windows.map((window) => (
                  <UsageBar key={window.id} window={window} />
                ))}
              </ul>
            ) : (
              plan.message && <p className="mt-ds-2 text-fg-secondary">{plan.message}</p>
            )}
          </section>
        )}
      </PopoverContent>
    </Popover>
  );
}

const tones = { ok: "neutral", warning: "warning", danger: "danger" } as const;

function UsageBar({ window }: { window: NativeUsageWindow }) {
  const { tone } = window;
  return (
    <li>
      <p className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate font-medium">{window.label}</span>
        <span className="shrink-0 text-fg-secondary tabular-nums">{window.summary}</span>
      </p>
      <Progress
        aria-label={window.label}
        aria-valuenow={window.percent ?? undefined}
        className="mt-ds-1"
        value={window.percent ?? 0}
        tone={tone ? tones[tone] : "none"}
        fillProps={{ "data-usage-tone": tone ?? "unknown" }}
      />
    </li>
  );
}
