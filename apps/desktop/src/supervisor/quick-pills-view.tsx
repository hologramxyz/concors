import { useContext, useState } from "react";
import { ComposerSendContext } from "@/agents/composer-extras";
import { Button } from "@/components/ui/button";
import { CompactLayoutContext } from "@/components/compact-layout";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { QuickPill } from "./quick-pills";

/**
 * Up to three pills just above the Supervisor's reply box, in the setup screen's suggestion style
 * (outline, fully rounded): an action pill runs its action at once, as "Allow all" and "Decline" do
 * in a status message; a message pill sends its words as the person's message. On a phone they
 * scroll sideways in one row, each a 44pt target.
 */
export function QuickPills({ pills }: { pills: readonly QuickPill[] }) {
  const connection = useContext(TerminalConnectionContext);
  const send = useContext(ComposerSendContext);
  const compact = useContext(CompactLayoutContext);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!pills.length) return null;
  const run = async (pill: QuickPill) => {
    if (pill.kind === "message") return send?.(pill.label);
    if (!connection) return;
    setBusy(pill.label);
    setError(null);
    try {
      const result = await connection.requestSupervisor(
        pill.kind === "allow"
          ? { kind: "allow-all", itemId: pill.statusId }
          : { kind: "decline-item", itemId: pill.statusId, entryId: pill.entryId },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not do that");
    } finally {
      setBusy(null);
    }
  };
  return (
    <div data-quick-pills="" className={compact ? "space-y-1" : "space-y-1.5"}>
      <div
        role="group"
        aria-label="Quick actions"
        className={
          compact ? "tab-strip flex gap-2 overflow-x-auto" : "flex flex-wrap items-center gap-1.5"
        }
      >
        {pills.map((pill) => (
          <Button
            key={`${pill.kind}:${pill.label}`}
            type="button"
            variant="outline"
            size="sm"
            data-quick-pill={pill.kind}
            disabled={busy !== null}
            className={`rounded-full ${compact ? "shrink-0 whitespace-nowrap" : ""}`}
            onClick={() => void run(pill)}
          >
            {pill.label}
          </Button>
        ))}
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
