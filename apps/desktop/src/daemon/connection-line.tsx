import { useEffect, useState } from "react";
import type { Host } from "@concors/client-core";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { connectionNotice } from "./connection-notice";
import { UnreachableHelpButton } from "./unreachable-dialog";
import type { DaemonConnectionHandle } from "./use-daemon-connection";

/** A machine that refuses at once would otherwise answer a press with nothing anyone could see. */
const RETRY_SHOWN_MS = 1_500;

/**
 * The quiet line over the page while its machine is away. It is the only notice of that, and it
 * leaves by itself once the machine is back; errors about anything else are not its business.
 */
export function ConnectionLine({
  host,
  organizationId,
  connection,
  refused,
}: {
  host: Host;
  organizationId: string | undefined;
  connection: Pick<DaemonConnectionHandle, "state" | "link" | "error" | "failed" | "reconnectNow">;
  refused: boolean;
}) {
  const notice = connectionNotice(host.label, connection, refused);
  const { status } = connection.state;
  const trying = status === "connecting" || status === "handshaking";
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
    connection.reconnectNow();
  };
  return (
    <Reveal show={notice !== null} className="shrink-0">
      {notice && (
        <div
          role={notice.kind === "reconnecting" ? "status" : "alert"}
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
            {notice.kind !== "revoked" && (
              <UnreachableHelpButton host={host} organizationId={organizationId} onRetry={retry} />
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-busy={retrying !== null || undefined}
              onClick={retry}
            >
              {retrying ? "Retrying…" : "Retry now"}
            </Button>
          </span>
        </div>
      )}
    </Reveal>
  );
}
