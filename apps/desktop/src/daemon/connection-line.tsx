import { useEffect, useState } from "react";
import type { Host } from "@concors/client-core";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import type { ConnectionNotice } from "./connection-notice";
import { UnreachableHelpButton } from "./unreachable-dialog";

/** A machine that refuses at once would otherwise answer a press with nothing anyone could see. */
const RETRY_SHOWN_MS = 1_500;

/**
 * The quiet line over the page while its machine is away. It is the only notice of that, and it
 * leaves by itself once the machine is back; errors about anything else are not its business.
 */
export function ConnectionLine({
  notice,
  host,
  organizationId,
  trying,
  onRetry,
  className,
}: {
  notice: ConnectionNotice | null;
  /** The machine to explain; null where there is nothing to explain about it. */
  host: Host | null;
  organizationId: string | undefined;
  /** An attempt to reach the machine is under way. */
  trying: boolean;
  onRetry: () => void;
  className?: string;
}) {
  // Only a retry that was asked for is shown; the line already says the automatic ones go on.
  const [retrying, setRetrying] = useState<"asked" | "seen" | null>(null);
  if (retrying === "seen" && !trying) setRetrying(null);
  useEffect(() => {
    if (retrying !== "asked") return;
    const timer = setTimeout(() => setRetrying("seen"), RETRY_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [retrying]);
  const retry = () => {
    if (retrying) return;
    setRetrying("asked");
    onRetry();
  };
  return (
    <Reveal show={notice !== null} className={cn("shrink-0", className)}>
      {notice && (
        <div
          role={notice.kind === "reconnecting" || notice.kind === "offline" ? "status" : "alert"}
          className="flex min-h-ds-8 flex-wrap items-center gap-x-ds-2 py-ds-1 pr-ds-2 pl-ds-4 text-xs text-fg-secondary"
        >
          {/* As wide as its words, so the actions drop below before any of them is cut off. */}
          <span className="flex min-w-0 flex-auto items-baseline gap-ds-2">
            <span
              aria-hidden="true"
              className={cn(
                "size-[5px] shrink-0 -translate-y-0.5 rounded-full",
                notice.kind === "revoked"
                  ? "bg-status-danger-mark"
                  : "animate-pulse bg-status-warning-mark motion-reduce:animate-none",
              )}
            />
            <span className="min-w-0 wrap-anywhere">{notice.text}</span>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-ds-2">
            {host && notice.kind !== "revoked" && notice.kind !== "offline" && (
              <UnreachableHelpButton host={host} organizationId={organizationId} onRetry={retry} />
            )}
            {notice.kind !== "offline" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-busy={retrying !== null || undefined}
                onClick={retry}
              >
                {retrying ? "Retrying…" : "Retry now"}
              </Button>
            )}
          </span>
        </div>
      )}
    </Reveal>
  );
}
