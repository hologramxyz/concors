import type { Host } from "@concors/client-core";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Reveal } from "@/components/ui/reveal";
import { connectionNotice } from "./connection-notice";
import { UnreachableHelpButton } from "./unreachable-dialog";
import type { DaemonConnectionHandle } from "./use-daemon-connection";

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
  connection: Pick<DaemonConnectionHandle, "link" | "error" | "reconnectNow">;
  refused: boolean;
}) {
  const notice = connectionNotice(host.label, connection, refused);
  return (
    <Reveal show={notice !== null} className="shrink-0">
      {notice && (
        <div
          role={notice.kind === "reconnecting" ? "status" : "alert"}
          className="flex h-ds-8 items-center gap-ds-2 pr-ds-2 pl-ds-4 text-xs text-fg-secondary"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-[5px] shrink-0 rounded-full",
              notice.kind === "revoked"
                ? "bg-status-danger-mark"
                : "animate-pulse bg-status-warning-mark motion-reduce:animate-none",
            )}
          />
          <span className="min-w-0 flex-1 truncate">{notice.text}</span>
          {notice.kind !== "revoked" && (
            <UnreachableHelpButton
              host={host}
              organizationId={organizationId}
              onRetry={connection.reconnectNow}
            />
          )}
          <Button type="button" variant="ghost" size="sm" onClick={connection.reconnectNow}>
            Retry now
          </Button>
        </div>
      )}
    </Reveal>
  );
}
