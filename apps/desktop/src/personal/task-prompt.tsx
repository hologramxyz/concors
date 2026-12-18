import { CompactLayoutContext } from "@/components/compact-layout";
import { useFollowUpMode } from "@/agents/follow-ups";
import { useEffect, useContext, useState, useRef } from "react";
import { ArrowUp } from "lucide-react";
import type { AgentInfo } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";

import { taskOperation } from "./task-operation";
export function TaskPrompt({
  agent,
  canEdit,
  close,
  onDelivered,
}: {
  agent: AgentInfo;
  canEdit: boolean;
  close: () => void;
  onDelivered: (result: "sent" | "queued") => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const sending = useRef(false);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const text = draft.trim();
  const compact = useContext(CompactLayoutContext);
  const mode = useFollowUpMode();
  const op = taskOperation(agent, text, mode);
  const queue = op.kind === "queue-add";
  const available = (kind: typeof op.kind) =>
    connection?.state.status === "ready" &&
    (kind !== "queue-add" || connection.state.daemon.capabilities?.includes("agent-queue"));
  const ready = available(op.kind);
  const send = async (alternate = false) => {
    const operation = alternate ? taskOperation(agent, text, mode, true) : op;
    if (!connection || !canEdit || !available(operation.kind) || !text || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    const key = JSON.stringify(operation);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    try {
      const { outcome } = await connection.requestAgent(operation, attempt.current.id);
      if (outcome.status === "error") {
        attempt.current = null;
        throw new Error(outcome.message);
      }
      // A live session update can move this task out of Needs you before the acknowledgement.
      // Report it to the board, but never close a different review.
      onDelivered(operation.kind === "queue-add" ? "queued" : "sent");
      if (mounted.current) close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Message not sent. Try again.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <form
      data-needs-you-reply=""
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      className="grid gap-1 rounded-xl bg-popover p-3 text-popover-foreground shadow-md ring-1 ring-foreground/10 focus-within:ring-ring"
    >
      <div className="flex items-end gap-2">
        <textarea
          aria-label="Message this session"
          className="field-sizing-content max-h-28 min-h-9 flex-1 resize-none py-2 text-ui outline-none"
          disabled={!canEdit || busy}
          maxLength={16000}
          rows={1}
          placeholder={
            !canEdit
              ? "Read-only chat"
              : queue
                ? "Queue a follow-up…"
                : op.kind === "steer"
                  ? "Steer this session…"
                  : "Message this session…"
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(!compact && (e.metaKey || e.ctrlKey));
            }
          }}
        />
        <Button
          type="submit"
          size="icon-sm"
          aria-label={queue ? "Queue follow-up" : "Send to session"}
          disabled={!ready || !canEdit || busy || !text}
        >
          <ArrowUp />
        </Button>
      </div>
      {busy ? (
        <span role="status" className="text-xs text-muted-foreground">
          Sending…
        </span>
      ) : (
        queue &&
        canEdit && (
          <span className="text-xs text-muted-foreground">
            {agent.pending.length
              ? "Sends after you answer the request above."
              : agent.queuePaused
                ? "Resume the queue in chat to continue."
                : "Sends after the current turn."}
          </span>
        )
      )}
      {(!ready || error) && (
        <span className="text-xs text-destructive" role="alert">
          {error || "Open the connected chat to send a message."}
        </span>
      )}
    </form>
  );
}
