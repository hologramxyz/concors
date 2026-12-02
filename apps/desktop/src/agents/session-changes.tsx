import { useContext, useState } from "react";
import { FileDiff, GitCompare, TriangleAlert } from "lucide-react";
import { changedFilesLabel, type AgentInfo, type FileOverlap } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { chatName } from "./chat-actions";
import { useAgents } from "./context";
import { setReviewOpen, useReviewOpen, useTracksChanges } from "./review-changes-state";

/**
 * In a chat's header: how many files the chat changed and has not committed, and the button that
 * opens Review changes beside it. Absent while there is nothing to review.
 */
export function ReviewChangesButton({ agent }: { agent: AgentInfo | undefined }) {
  const tracks = useTracksChanges();
  const open = useReviewOpen(agent?.id);
  const files = agent?.changes?.files ?? 0;
  if (!agent || !tracks || (!files && !open)) return null;
  return (
    <span className="flex min-w-0 shrink items-center gap-1.5">
      {!!files && (
        <span className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground">
          <FileDiff className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{changedFilesLabel(files)}</span>
        </span>
      )}
      <Button
        variant={open ? "secondary" : "ghost"}
        aria-pressed={open}
        onClick={() => setReviewOpen(agent.id, !open)}
      >
        <GitCompare />
        Review changes
      </Button>
    </span>
  );
}

/**
 * Same-file warnings, above the prompt box: another chat in this folder also has uncommitted
 * changes to a file this one changed. "Wait for it" holds this chat's queued messages until the
 * other's turn ends; "Keep going" dismisses the warning. Both chats get their own card.
 */
export function FileOverlapNotices({ agent, canEdit }: { agent: AgentInfo; canEdit: boolean }) {
  const tracks = useTracksChanges();
  const agents = useAgents();
  if (!tracks || !agent.fileOverlaps?.length) return null;
  return (
    <>
      {agent.fileOverlaps.map((overlap) => (
        <OverlapCard
          key={overlap.id}
          agent={agent}
          overlap={overlap}
          other={agents.find((item) => item.id === overlap.sessionId)}
          canEdit={canEdit}
        />
      ))}
    </>
  );
}

function OverlapCard({
  agent,
  overlap,
  other,
  canEdit,
}: {
  agent: AgentInfo;
  overlap: FileOverlap;
  other: AgentInfo | undefined;
  canEdit: boolean;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = other ? chatName(other) : "Another chat";
  const file = overlap.path.split("/").pop() ?? overlap.path;
  const working = !!other && ["starting", "working", "needs_input"].includes(other.status);
  const answer = async (action: "wait" | "dismiss") => {
    if (!connection) return;
    setBusy(true);
    setError(null);
    try {
      const result = await connection.requestChanges(
        { kind: "overlap", sessionId: agent.id, overlapId: overlap.id, action },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not answer");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      aria-label={`${name} is also editing ${file}`}
      className="rounded-xl border bg-muted/50 p-3 text-sm"
    >
      <div className="flex items-start gap-2.5">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {name} is also editing {file}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground" title={overlap.path}>
            {overlap.waiting
              ? `Waiting for ${name} to finish. Messages you queue here wait too.`
              : overlap.path}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {working && !overlap.waiting && (
            <Button
              variant="outline"
              disabled={!canEdit || busy}
              onClick={() => void answer("wait")}
            >
              Wait for it
            </Button>
          )}
          <Button
            variant="outline"
            disabled={!canEdit || busy}
            onClick={() => void answer("dismiss")}
          >
            Keep going
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
