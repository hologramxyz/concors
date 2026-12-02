import { GitCompare } from "lucide-react";
import { changedFilesLabel } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { setReviewOpen, useReviewOpen, useTracksChanges } from "@/agents/review-changes-state";
import { NativeHeaderButton } from "./native-header-button";

/**
 * The phone's way into Review changes: desktop's pane header says "3 files changed" beside a
 * Review changes button, and a phone has no pane header, so the count sits in the header's row
 * as one glass pill between the workspace name and Files. It opens the same panel desktop does,
 * which fills the chat on a phone; tapping it again, or the panel's own close, returns to the chat.
 * Absent while the chat has nothing to review, exactly as desktop's button is.
 */
export function MobileReviewChangesButton({ sessionId }: { sessionId: string | null | undefined }) {
  const tracks = useTracksChanges();
  const agent = useAgents().find((item) => item.id === sessionId);
  const open = useReviewOpen(agent?.id);
  const files = agent?.changes?.files ?? 0;
  if (!agent || !tracks || (!files && !open)) return null;
  // Short enough to leave the workspace name room on a narrow phone; the label says it in full.
  const count = files ? `${files} ${files === 1 ? "file" : "files"}` : "Review";
  return (
    <NativeHeaderButton
      icon="changes"
      nativeTitle={count}
      className="mobile-review-changes mobile-glass"
      aria-label={files ? `Review changes, ${changedFilesLabel(files)}` : "Review changes"}
      aria-pressed={open}
      onClick={() => setReviewOpen(agent.id, !open)}
    >
      <GitCompare aria-hidden="true" />
      <span>{count}</span>
    </NativeHeaderButton>
  );
}
