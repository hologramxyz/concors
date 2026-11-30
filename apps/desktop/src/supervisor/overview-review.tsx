import { useContext, useState } from "react";
import { ChevronDown, ChevronUp, MessageCircle, X } from "lucide-react";
import type { AgentPending } from "@concors/protocol";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts, approvalSummary } from "@/agents/approval-summary";
import { ApprovalDetailsView, PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { OverviewRow } from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";

export function OverviewReview({
  row,
  workspace,
  sentence,
  index,
  count,
  onMove,
  onClose,
  onOpen,
  onAsk,
  canAsk,
}: {
  row: OverviewRow;
  workspace: string;
  sentence: React.ReactNode;
  index: number;
  count: number;
  onMove: (direction: number) => void;
  onClose: () => void;
  onOpen: () => void;
  onAsk: (() => void) | undefined;
  canAsk: boolean;
}) {
  const { agent } = row;
  const pending = agent.pending[0];
  const approval = pending?.kind === "approval" ? pending : undefined;
  const details = approval ? approvalDetails(approval)?.view : null;
  const review =
    details?.kind === "command"
      ? { ...details, folder: details.folder ?? agent.directory }
      : details;
  const grants = approval && review ? approvalParts(approval).grants : [];
  const fallback = approval && !review ? approvalSummary(approval) : "";
  // A paused queue's instructions in full, as they were queued; one sent with only files is named
  // by them.
  const paused = row.needs?.action === "Queue paused";
  // A command with no words of its own is said once, in its box with where it runs: the title
  // only says what is asked.
  const commandOnce =
    !!approval &&
    !row.needs?.description &&
    !!row.needs?.code &&
    (review?.kind === "command" || !!fallback);
  const waiting = paused
    ? (agent.queue ?? [])
        .map((item) => item.text.trim() || item.attachments.map((file) => file.name).join(", "))
        .filter(Boolean)
        .join("\n\n")
    : "";
  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-1">
        <span role="status" className="mr-auto text-sm">
          Needs you{" "}
          <span className="text-muted-foreground">
            {index + 1} of {count}
          </span>
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous item"
          disabled={index === 0}
          onClick={() => onMove(-1)}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next item"
          disabled={index === count - 1}
          onClick={() => onMove(1)}
        >
          <ChevronDown />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close review" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="shrink-0 space-y-1">
        {sentence && (
          <h3
            className={
              review?.kind === "command" && !row.needs?.description
                ? "truncate text-sm font-medium"
                : "text-sm font-medium break-words"
            }
          >
            {commandOnce ? "Approve" : sentence}
          </h3>
        )}
        <p className="text-xs break-words text-muted-foreground">
          {workspace && `${workspace} / `}
          <span className="font-medium">{supervisorAgentName(agent)}</span>
        </p>
      </div>
      {(review || fallback || waiting) && (
        <div className="flex min-h-0 flex-col" data-overview-review-details="">
          <ApprovalDetailsView view={review ?? { kind: "input", text: fallback || waiting }} />
        </div>
      )}
      {grants.map((grant) => (
        <p key={grant} className="text-xs break-words text-muted-foreground">
          {grant}
        </p>
      ))}
      {approval?.plan && <p className="text-sm break-words whitespace-pre-wrap">{approval.plan}</p>}
      {row.needs?.action === "Failed" && agent.error && (
        <p className="text-sm break-words whitespace-pre-wrap">{agent.error}</p>
      )}
      {pending?.kind === "questions" && (
        <QuestionAnswer
          key={pending.id}
          sessionId={agent.id}
          pending={pending}
          title={row.needs?.text}
        />
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2">
        {approval && <QuickApproval key={approval.id} agent={agent} pending={approval} />}
        {paused && (
          // As the row's own: the queue is resumed in its chat.
          <Button size="xs" variant="outline" onClick={onOpen}>
            Review queue
          </Button>
        )}
        {onAsk && (
          <Button variant="ghost" size="xs" disabled={!canAsk} onClick={onAsk}>
            <MessageCircle />
            Ask Supervisor
          </Button>
        )}
        <Button variant="outline" size="xs" className="ml-auto" onClick={onOpen}>
          Open chat
        </Button>
      </div>
    </div>
  );
}

function QuestionAnswer({
  sessionId,
  pending,
  title,
}: {
  sessionId: string;
  pending: AgentPending;
  /** The card's title, which a single question is. */
  title: string | undefined;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <PendingInput
        pending={pending}
        embeddedQuestion
        embeddedTitle={title}
        disabled={busy || connection?.state.status !== "ready"}
        onRespond={async (value) => {
          if (!connection || busy) return;
          setBusy(true);
          setError(null);
          try {
            const result = await connection.requestAgent(
              { kind: "respond", sessionId, pendingId: pending.id, ...value },
              crypto.randomUUID(),
            );
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Could not answer");
            setBusy(false);
          }
        }}
      />
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
