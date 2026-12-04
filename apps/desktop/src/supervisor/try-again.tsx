import { useContext, useState } from "react";
import type { AgentInfo } from "@concors/protocol";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";

/**
 * Runs a failed turn again where the failure is reported, as the daemon's "retry" does it: a
 * failed hand-off goes to the asked bot again, anything else resends what the turn was working on.
 * The item leaves Needs you as the new turn starts; an error stays beside the button.
 */
export function TryAgain({
  agent,
  className,
  outline = false,
}: {
  agent: AgentInfo;
  className?: string;
  /** In the outline style, as every answer on Overview's rows and cards. */
  outline?: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!connection) return null;
  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await connection.requestSupervisor(
        { kind: "retry", sessionId: agent.id },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not try again");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <Button
        size="xs"
        variant={outline ? "outline" : "default"}
        disabled={busy || connection.state.status !== "ready"}
        onClick={() => void retry()}
      >
        Try again
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}
