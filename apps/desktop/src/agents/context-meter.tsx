// DOM adaptation of Paseo components/context-window-meter.tsx; Apache-2.0.
// Copyright (c) 2025-present Mohamed Boudra. See third-party/paseo-LICENSE.
import { Popover } from "radix-ui";
import { useContext, useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "cn";
import type { AgentInfo } from "@concors/protocol";
import type { NativeUsageWindow } from "@concors/client-core";
import { ComposerSurfaceContext } from "./composer-expansion";
import { usageView } from "./context-window";
import { usePlanUsage } from "./use-plan-usage";
import { ControlTooltip } from "./control-tooltip";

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
    <Popover.Root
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
        <Popover.Trigger
          type="button"
          aria-label="Context window"
          className="agent-control"
          onPointerEnter={() => setQuiet(false)}
          onBlur={() => setQuiet(false)}
        >
          {/* On the icon system's 24 grid, 14px: the ring's 1.5px stroke is 24 × 1.5 / 14 units. */}
          <svg
            aria-hidden="true"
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
        </Popover.Trigger>
      </ControlTooltip>
      <Popover.Portal>
        <Popover.Content
          data-composer-surface={composerSurface}
          side="top"
          sideOffset={8}
          align="end"
          className="z-50 w-80 rounded-xl border bg-popover p-4 text-sm shadow-lg"
        >
          <section aria-label="Context window">
            <p className="font-medium">Context window</p>
            <p className="mt-2 text-muted-foreground">{context.summary}</p>
            {context.detail && (
              <p className="mt-1 text-xs text-muted-foreground">{context.detail}</p>
            )}
          </section>
          {plan && (
            <section aria-label="Plan usage" className="mt-4 border-t pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">
                  Plan usage
                  {plan.label && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {plan.label}
                    </span>
                  )}
                </p>
                <ControlTooltip text="Refresh plan usage">
                  <button
                    type="button"
                    aria-label="Refresh plan usage"
                    disabled={plan.loading}
                    onClick={() => refresh(true)}
                    className="rounded p-1 text-muted-foreground hover:text-foreground"
                  >
                    <RefreshCw className={cn("size-ds-icon-xs", plan.loading && "animate-spin")} />
                  </button>
                </ControlTooltip>
              </div>
              {plan.error && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {plan.error}
                </p>
              )}
              {plan.windows.length ? (
                <ul className="mt-2.5 space-y-2.5">
                  {plan.windows.map((window) => (
                    <UsageBar key={window.id} window={window} />
                  ))}
                </ul>
              ) : (
                plan.message && <p className="mt-2 text-muted-foreground">{plan.message}</p>
              )}
            </section>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const tones = {
  ok: "bg-foreground/70",
  warning: "bg-status-warning-mark",
  danger: "bg-destructive",
} as const;

function UsageBar({ window }: { window: NativeUsageWindow }) {
  const { tone } = window;
  return (
    <li>
      <p className="flex items-baseline justify-between gap-2 text-xs">
        <span className="min-w-0 truncate font-medium">{window.label}</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">{window.summary}</span>
      </p>
      <div
        role="progressbar"
        aria-label={window.label}
        aria-valuenow={window.percent ?? undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-1 h-1 overflow-hidden rounded-full bg-muted"
      >
        <div
          data-usage-tone={tone ?? "unknown"}
          className={cn("h-full rounded-full", tone ? tones[tone] : "bg-transparent")}
          style={{ width: `${Math.min(100, Math.max(0, window.percent ?? 0))}%` }}
        />
      </div>
    </li>
  );
}
