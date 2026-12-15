import {
  useCallback,
  useContext,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { ChevronDown, ChevronUp, Ellipsis, X } from "lucide-react";
import type { SupervisorBrief } from "@concors/protocol";
import { cn } from "cn";
import { AskTaskBot } from "@/team/ask-task-bot";
import { AgentStartedContext } from "@/agents/context";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { shortAge } from "@/lib/format-date";
import { currentBrief, taskSummary, type PersonalTask } from "./work";
import { reviewAt, reviewKey, type Review } from "./task-review";
import { quickResponses } from "./quick-responses";
import { ReviewRequest } from "./task-responses";

/** The desktop Needs you queue from Overview. Only the request changes as you step
 * through it. Opening the linked chat always takes you back to its workspace. */
export function TaskDialog({
  queue,
  review,
  setReview,
  briefs,
  several,
  now,
  canEdit,
  ask,
}: {
  queue: PersonalTask[];
  review: Review;
  setReview: (review: Review | null) => void;
  briefs: ReadonlyMap<string, SupervisorBrief> | undefined;
  several: boolean;
  now: number;
  canEdit: boolean;
  ask: (sessionId: string, draft: string) => void;
}) {
  const open = useContext(AgentStartedContext);
  const [shownFor, setShownFor] = useState<string | null>(null);
  const [top, setTop] = useState<number | null>(null);
  // Measure before the opening zoom so the controls stay put as the height changes.
  const anchor = useCallback((node: HTMLDivElement | null) => {
    if (node) setTop(Math.round(node.offsetTop - node.offsetHeight / 2));
  }, []);
  const opener = useRef<HTMLElement | null>(null);
  const index = queue.findIndex((row) => reviewKey(row) === review.key);
  const task = queue[index];
  if (!task) return null;
  const { agent, project, title } = task;
  const pending = agent.pending[0];
  const age = shortAge(agent.updatedAt, now);
  const heading = taskSummary(agent) || pending?.title || "Check the chat";
  const message = currentBrief(agent, briefs?.get(agent.id))?.reply.trim();
  const shown = shownFor === review.key;
  const details =
    pending?.kind === "approval" && quickResponses(pending).length
      ? "command"
      : agent.error && !pending
        ? "details"
        : null;
  const close = () => setReview(null);
  const go = () => {
    opener.current = null;
    close();
    open?.(agent.id);
  };
  const move = (offset: number) => {
    const next = queue[index + offset];
    if (next) setReview(reviewAt(queue, next, offset > 0 ? "next" : "previous"));
  };
  return (
    <Dialog open onOpenChange={(visible) => !visible && close()}>
      <DialogContent
        aria-label="Review Needs you item"
        aria-describedby={undefined}
        showCloseButton={false}
        onOpenAutoFocus={() => {
          opener.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener.current?.isConnected) opener.current.focus();
        }}
        onKeyDown={pickChoice}
        ref={anchor}
        style={top === null ? undefined : ({ "--needs-you-top": `${top}px` } as CSSProperties)}
        className={cn(
          "max-w-[480px] gap-2 overflow-visible bg-transparent p-0 ring-0",
          top !== null &&
            "top-(--needs-you-top) max-h-[calc(100dvh-var(--needs-you-top)-1rem)] translate-y-0",
        )}
      >
        <DialogTitle className="sr-only">Review Needs you item</DialogTitle>
        <div className="chat-scroll min-h-0 overflow-y-auto overscroll-contain rounded-xl bg-popover p-5 text-popover-foreground ring-1 ring-foreground/10">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-1">
              <span role="status" className="mr-auto text-ui font-medium text-foreground">
                Needs you{" "}
                <span className="text-muted-foreground">
                  {index + 1} of {queue.length}
                </span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Previous item"
                disabled={index === 0}
                onClick={() => move(-1)}
              >
                <ChevronUp />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Next item"
                disabled={index === queue.length - 1}
                onClick={() => move(1)}
              >
                <ChevronDown />
              </Button>
              <DropdownMenu key={review.key}>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="More actions">
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {details && (
                    <DropdownMenuItem onSelect={() => setShownFor(shown ? null : review.key)}>
                      {shown ? "Hide" : "Show"} {details}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={go}>Open chat</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="ghost" size="icon-sm" aria-label="Close review" onClick={close}>
                <X />
              </Button>
            </div>
            <div
              key={review.key}
              className={cn(
                "flex min-w-0 flex-col gap-4",
                review.direction && "duration-200 motion-safe:animate-in motion-safe:fade-in-0",
                review.direction === "next" && "motion-safe:slide-in-from-bottom-2",
                review.direction === "previous" && "motion-safe:slide-in-from-top-2",
              )}
            >
              <div className="flex flex-col gap-1">
                <h3 className="font-heading text-base leading-snug font-semibold wrap-anywhere text-foreground">
                  {heading}
                </h3>
                <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                  {several && <span className="-mr-1 wrap-anywhere">{project} /</span>}
                  <button
                    type="button"
                    role="link"
                    onClick={go}
                    className="text-link min-w-0 rounded-sm text-left wrap-anywhere underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {title}
                  </button>
                  <span>{age === "now" ? "Waiting since just now" : `Waiting ${age}`}</span>
                </p>
              </div>
              {message && message !== heading && (
                <p className="selectable text-ui wrap-anywhere">{message}</p>
              )}
              {pending ? (
                <ReviewRequest
                  sessionId={agent.id}
                  pending={pending}
                  canEdit={canEdit}
                  heading={heading}
                  expanded={shown}
                />
              ) : (
                <>
                  {shown && agent.error && (
                    <p className="selectable text-ui wrap-anywhere">{agent.error}</p>
                  )}
                  <Button className="self-end" onClick={go}>
                    {agent.queuePaused ? "Review queue" : "Open chat"}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
        <AskTaskBot
          key={review.key}
          target={{ kind: "chat", projectId: agent.projectId, sessionId: agent.id }}
          title={title}
          card={{
            review: (draft) => {
              opener.current = null;
              ask(agent.id, draft);
            },
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Overview's keyboard shortcuts also work with focus on the popup's navigation
 * buttons. Leave typing, menu shortcuts and the bot prompt alone. */
function pickChoice(event: KeyboardEvent<HTMLDivElement>) {
  const target = event.target;
  const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
  if (
    event.defaultPrevented ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    !(target instanceof HTMLElement) ||
    !event.currentTarget.contains(target) ||
    (target.closest('input, textarea, select, [contenteditable="true"]') &&
      !(arrow && target.matches("[data-choice-row]")))
  )
    return;
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("[data-choice-row]"));
  if (!rows.length) return;
  let index: number;
  if (/^[a-z]$/i.test(event.key)) {
    index = event.key.toLowerCase().charCodeAt(0) - 97;
  } else if (arrow) {
    const at = rows.findIndex(
      (row) => row === target || row.getAttribute("aria-checked") === "true",
    );
    index = event.key === "ArrowDown" ? (at + 1) % rows.length : (at <= 0 ? rows.length : at) - 1;
  } else return;
  const row = rows[index];
  if (!row) return;
  event.preventDefault();
  row.click();
  row.focus();
}
