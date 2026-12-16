import { useContext, useState, useRef } from "react";
import { ArrowUp } from "lucide-react";
import type { AgentInfo, AgentOperation } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";

// A follow-up must never grant a permission or answer a different pending question.
export function taskOperation(agent: AgentInfo, text: string): AgentOperation {
  const sessionId = agent.id;
  if (
    agent.status === "working" &&
    agent.turnId &&
    agent.controls?.steer &&
    !agent.turnId.startsWith("pending:") &&
    !agent.pending.length &&
    !text.startsWith("/")
  )
    return { kind: "steer", turnId: agent.turnId, sessionId, text };
  if (
    agent.pending.length ||
    ["starting", "working", "needs_input"].includes(agent.status) ||
    agent.queue?.length
  )
    return { kind: "queue-add", sessionId, text };
  return { kind: "send", sessionId, text };
}
export function TaskPrompt({
  agent,
  canEdit,
  close,
}: {
  agent: AgentInfo;
  canEdit: boolean;
  close: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const text = draft.trim();
  const op = taskOperation(agent, text);
  const queue = op.kind === "queue-add";
  const ready =
    connection?.state.status === "ready" &&
    (!queue || connection.state.daemon.capabilities?.includes("agent-queue"));
  const send = async () => {
    if (!connection || !canEdit || !ready || !text || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    const key = JSON.stringify(op);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    try {
      const { outcome } = await connection.requestAgent(op, attempt.current.id);
      if (outcome.status === "error") {
        attempt.current = null;
        throw new Error(outcome.message);
      }
      close();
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
              void send();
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
      {queue && canEdit && (
        <span className="text-xs text-muted-foreground">
          {agent.pending.length
            ? "Queued until you answer the request above."
            : agent.queuePaused
              ? "Resume the queue in chat to continue."
              : "Sends after the current turn."}
        </span>
      )}
      {(!ready || error) && (
        <span className="text-xs text-destructive" role="alert">
          {error || "Open the connected chat to send a message."}
        </span>
      )}
    </form>
  );
}
