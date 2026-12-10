import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { shortAge } from "@/lib/format-date";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import type { ReviewState } from "./needs-you-rows";
import { reviewTitle } from "./plain-status";
import { shortPaths } from "./card-path";
import { reviewKey, severalWorkspaces, type OverviewRow } from "./overview-model";
import { OverviewReview } from "./overview-review";

/**
 * The review of what needs the person, as a centred dialog over the dimmed page: opened from a List
 * row or a Board card on that item, or from the Supervisor's Needs you count on the oldest. Its
 * previous and next step through the rest; once an item is answered it moves on to the next one
 * still waiting, and closes when none are left. Escape, its close button and the dimmed area close
 * it. Under it, a reply box sends the person's words to the Supervisor about this item.
 */
export function NeedsYouDialog({
  workspace,
  rows,
  review,
  setReview,
  names,
  now,
  supervisorName = "Supervisor",
  canAsk,
  onSend,
  onOpenAgent,
}: {
  workspace: WorkspaceSnapshot | null;
  rows: OverviewRow[];
  review: ReviewState | null;
  setReview: (next: ReviewState | null) => void;
  names: ReadonlyMap<string, string>;
  now: number;
  supervisorName?: string;
  canAsk: boolean;
  /** Sends the person's words to the Supervisor with the item's chat mentioned. */
  onSend: (agent: AgentInfo, text: string) => Promise<void>;
  onOpenAgent: (sessionId: string) => void;
}) {
  const keys = rows.map(reviewKey);
  const position = review ? keys.indexOf(review.key) : -1;
  const active = rows[position];
  // Its workspace before the chat's name only when what waits comes from more than one, as on the
  // rows.
  const several = severalWorkspaces(rows);
  const short = shortPaths(workspace, active?.agent);
  // An item answered while it shows gives way to the next one still waiting, or the first left
  // before it; with none left it closes.
  useLayoutEffect(() => {
    if (!review || position >= 0) return;
    const next = review.following.find((key) => keys.includes(key)) ?? keys[0];
    setReview(
      next ? { key: next, following: keys.slice(keys.indexOf(next) + 1), direction: "next" } : null,
    );
  });
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Focus goes back to what opened it, unless the person went on to a chat or the composer.
  const returnFocus = useRef(true);
  const opener = useRef<HTMLElement | null>(null);
  const close = () => {
    setReview(null);
    setReply("");
    setError(null);
  };
  const age = active ? shortAge(active.updatedAt, now) : "";
  // One short line: a question's question sentence, an approval's fixed phrase; the rest of a
  // question's words lead its body.
  const { title, rest } = active ? reviewTitle(active) : { title: "", rest: "" };
  const send = async () => {
    if (!active || !reply.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      returnFocus.current = false;
      await onSend(active.agent, reply);
      close();
    } catch (cause) {
      returnFocus.current = true;
      setError(cause instanceof Error ? cause.message : "Could not send");
    } finally {
      setSending(false);
    }
  };
  return (
    <Dialog open={!!active} onOpenChange={(next) => !next && close()}>
      <DialogContent
        aria-label="Review Needs you item"
        aria-describedby={undefined}
        showCloseButton={false}
        onOpenAutoFocus={() => {
          returnFocus.current = true;
          opener.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (returnFocus.current && opener.current?.isConnected) opener.current.focus();
        }}
        className="max-w-[480px] gap-0 p-5"
      >
        {/* Named for assistive tech without a second heading: the item's own title is the heading. */}
        <DialogTitle asChild>
          <span className="sr-only">Review Needs you item</span>
        </DialogTitle>
        {active && (
          <OverviewReview
            row={active}
            workspace={several ? (names.get(active.agent.projectId) ?? "") : ""}
            title={title}
            lead={rest}
            waited={age === "now" ? "Waiting since just now" : `Waiting ${age}`}
            short={short}
            index={position}
            count={keys.length}
            onMove={(offset) => {
              const key = keys[position + offset];
              if (!key) return;
              setReview({
                key,
                following: keys.slice(position + offset + 1),
                direction: offset > 0 ? "next" : "previous",
              });
            }}
            step={{ key: reviewKey(active), direction: review?.direction }}
            onClose={close}
            onOpen={() => {
              returnFocus.current = false;
              close();
              onOpenAgent(active.agent.id);
            }}
          />
        )}
        {active && (
          // Pinned under the item: words about it go to the Supervisor with its chat mentioned.
          <form
            data-needs-you-reply=""
            className="mt-5 shrink-0"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <InputGroup className="h-auto flex-col">
              <InputGroupAddon align="block-start" className="min-w-0 font-normal">
                <label
                  htmlFor="needs-you-reply"
                  className="line-clamp-1 min-w-0 text-xs break-all text-muted-foreground"
                >
                  {`About: ${title}`}
                </label>
              </InputGroupAddon>
              <div className="flex w-full min-w-0 items-center">
                <InputGroupInput
                  id="needs-you-reply"
                  className="text-ui md:text-ui"
                  value={reply}
                  disabled={!canAsk || sending}
                  placeholder={`Message ${supervisorName}`}
                  maxLength={15000}
                  onChange={(event) => setReply(event.target.value)}
                />
                <InputGroupButton
                  type="submit"
                  size="icon-xs"
                  variant="default"
                  aria-label={`Send to ${supervisorName}`}
                  className="mr-1.5"
                  disabled={!canAsk || sending || !reply.trim()}
                >
                  <ArrowUp />
                </InputGroupButton>
              </div>
            </InputGroup>
            {error && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {error}
              </p>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
