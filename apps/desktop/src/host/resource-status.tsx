import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { ConnectionState, DaemonConnection } from "@concors/daemon-client";
import { HOST_USAGE_CAPABILITY, type HostUsage } from "@concors/protocol";
import { connectionIndicator, HOST_USAGE_STALE_MS, usageSummary } from "./usage-display";

/** Kept outside the scrolling workspace so usage stays visible across app views and collapsed layouts. */
export function ResourceStatus({
  connection,
  state,
  reconnecting = false,
  machine,
  compact = false,
  onOpenResources,
}: {
  connection: DaemonConnection | null;
  state: ConnectionState;
  reconnecting?: boolean;
  machine: string;
  compact?: boolean;
  onOpenResources?: () => void;
}) {
  const [reading, setReading] = useState<{
    connection: DaemonConnection;
    usage: HostUsage | null;
    receivedAt: number;
    checkingSince: number | null;
  } | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!connection) return;
    const unsubscribe = connection.subscribeHostUsage((usage) => {
      const receivedAt = Date.now();
      setReading((previous) =>
        // A dropped connection clears usage; keep the last reading for a quick reconnect.
        !usage && connection.state.status !== "ready" && previous?.connection === connection
          ? previous
          : {
              connection,
              usage,
              receivedAt,
              // Only the initial subscription needs a grace period. Repeated null samples
              // must not restart it, and losing a real reading is immediately unavailable.
              checkingSince: usage
                ? null
                : previous?.connection === connection
                  ? previous.checkingSince
                  : receivedAt,
            },
      );
      setNow(receivedAt);
    });
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, [connection]);

  const current = reading?.connection === connection ? reading : null;
  const stale = !!current?.usage && now - current.receivedAt >= HOST_USAGE_STALE_MS;
  const status =
    state.status !== "ready"
      ? reconnecting
        ? "Reconnecting…"
        : current?.usage && !stale
          ? null
          : state.status === "connecting" || state.status === "handshaking"
            ? "Connecting…"
            : "Offline"
      : !state.daemon.capabilities?.includes(HOST_USAGE_CAPABILITY)
        ? "Update daemon for usage"
        : stale
          ? "Usage stale"
          : !current?.usage
            ? !current ||
              (current.checkingSince !== null && now - current.checkingSince < HOST_USAGE_STALE_MS)
              ? "Checking usage…"
              : "Usage unavailable"
            : null;
  const usage = status ? null : current?.usage;
  const summary = usage ? usageSummary(usage) : null;
  const high = summary?.highCpu || summary?.highMemory;
  const indicator = connectionIndicator(state.status, reconnecting);

  return (
    <div
      role="group"
      aria-label="Machine resource usage"
      data-usage-status={status ?? "live"}
      className={
        compact
          ? "mobile-tap-target relative mt-2 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-muted-foreground"
          : "relative flex min-h-7 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t bg-muted/50 px-3 py-1 text-[11px] text-muted-foreground"
      }
    >
      <span className={compact ? "sr-only" : "flex max-w-40 min-w-0 items-center gap-1.5"}>
        <span
          role="img"
          aria-label={indicator.label}
          data-connection={indicator.label.toLowerCase()}
          className={`size-[5px] shrink-0 rounded-full ${indicator.color}`}
        />
        <span className="truncate">{machine}</span>
      </span>
      <span className={`shrink-0 tabular-nums ${summary?.highCpu ? "text-destructive" : ""}`}>
        CPU {summary?.cpu ?? "—"}
      </span>
      <span className={`shrink-0 tabular-nums ${summary?.highMemory ? "text-destructive" : ""}`}>
        RAM{" "}
        {summary
          ? compact
            ? summary.memory
            : `${summary.memory} (${summary.memoryPercent})`
          : "—"}
      </span>
      {high && (
        <span className="flex items-center gap-1 text-destructive">
          <TriangleAlert className="size-ds-icon-xs" aria-hidden="true" />
          High usage
        </span>
      )}
      {status && <span>{status}</span>}
      {onOpenResources && (
        <button
          type="button"
          aria-label="Open resources"
          onClick={onOpenResources}
          className={`absolute inset-0 rounded-sm focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none ${compact ? "active:bg-foreground/5" : "hover:bg-foreground/5"}`}
        />
      )}
    </div>
  );
}
