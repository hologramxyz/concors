import { TeamContext } from "@/team/state";
import { useAssignment } from "@/team/host-jobs";
import { takeOverJob } from "@/team/job-control";
import { CompactLayoutContext } from "@/components/compact-layout";
import { useFollowUpMode } from "@/agents/follow-ups";
import { useEffect, useContext, useState, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArrowUp } from "lucide-react";
import type { AgentInfo } from "@concors/protocol";
import { fieldBoxEdge } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";

import type { FollowUpDraft } from "./task-follow-ups";
import { taskOperation } from "./task-operation";
export function TaskPrompt({
  promptRef,
  drafts,
  agent,
  canEdit,
  close,
  onDelivered,
  nextStepReply,
  nextStepActions,
}: {
  promptRef: RefObject<HTMLTextAreaElement | null>;
  drafts: FollowUpDraft[];
  agent: AgentInfo;
  canEdit: boolean;
  close: () => void;
  onDelivered: (result: "sent" | "queued") => void;
  nextStepReply?: string | undefined;
  nextStepActions?: HTMLElement | null;
}) {
  const connection = useContext(TerminalConnectionContext);
  const team = useContext(TeamContext);
  const assignment = useAssignment(agent);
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
  const send = async (message: string, alternate = false) => {
    const operation = taskOperation(agent, message, mode, alternate);
    if (!connection || !canEdit || !available(operation.kind) || !message.trim() || sending.current)
      return;
    sending.current = true;
    setBusy(true);
    setError("");
    const key = JSON.stringify(operation);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    try {
      if ((assignment.active || agent.botStart?.jobId) && team?.home.data?.botJobs) {
        await takeOverJob(agent, team.user, assignment.active);
        void assignment.index?.refresh();
      }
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
        void send(text);
      }}
      className="mx-ds-6 mb-ds-5 grid shrink-0 gap-ds-1"
    >
      {nextStepActions &&
        drafts.length > 0 &&
        createPortal(
          <span role="group" aria-label="Draft a follow-up" className="contents">
            {drafts.map(({ label, text: suggestion }, index) => (
              <Button
                key={label}
                type="button"
                variant={index === 0 ? "default" : "outline"}
                title={suggestion}
                aria-pressed={draft === suggestion}
                disabled={
                  !canEdit || busy || (!!draft && !drafts.some((option) => option.text === draft))
                }
                onClick={() => {
                  setDraft(draft === suggestion ? "" : suggestion);
                  promptRef.current?.focus();
                }}
              >
                {label}
              </Button>
            ))}
          </span>,
          nextStepActions,
        )}
      <div
        className={`flex min-w-0 items-end gap-ds-2 rounded-ds-md py-ds-1 pr-ds-1 pl-ds-3 pointer-coarse:items-center ${fieldBoxEdge}`}
      >
        <textarea
          ref={promptRef}
          aria-label="Message this session"
          className="field-sizing-content max-h-28 min-h-(--ds-size-control) min-w-0 flex-1 resize-none bg-transparent py-ds-1 text-ui leading-[20px] outline-none placeholder:text-fg-tertiary"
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
                  : "Send a follow-up…"
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send(text, !compact && (e.metaKey || e.ctrlKey));
            }
          }}
        />
        <Button
          type="submit"
          size="icon"
          aria-label={queue ? "Queue follow-up" : "Send to session"}
          disabled={!ready || !canEdit || busy || !text}
        >
          <ArrowUp />
        </Button>
      </div>
      {nextStepActions &&
        !drafts.length &&
        createPortal(
          <Button
            type="button"
            disabled={
              !!text ||
              !nextStepReply ||
              !canEdit ||
              busy ||
              !available(taskOperation(agent, nextStepReply, mode).kind)
            }
            onClick={() => {
              if (nextStepReply) void send(nextStepReply);
            }}
          >
            Confirm
          </Button>,
          nextStepActions,
        )}
      {busy ? (
        <span role="status" className="text-xs text-fg-secondary">
          Sending…
        </span>
      ) : (
        queue &&
        canEdit && (
          <span className="text-xs text-fg-secondary">
            {agent.pending.length
              ? "Sends after you answer the request above."
              : agent.queuePaused
                ? "Resume the queue in chat to continue."
                : "Sends after the current turn."}
          </span>
        )
      )}
      {(!ready || error) && (
        <span className="text-xs text-status-danger" role="alert">
          {error || "Open the connected chat to send a message."}
        </span>
      )}
    </form>
  );
}
