import { useRef, useCallback, useEffect, useState, type CSSProperties } from "react";
import type { SupervisorBrief } from "@concors/protocol";
import { TaskPrompt } from "./task-prompt";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import { MachineScope } from "@/machines/fleet";
import type { Source } from "@/machines/fleet-context";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { shortAge } from "@/lib/format-date";
import { taskSummary, currentBrief, type PersonalTask } from "./work";
import type { ReviewState } from "./task-review";
import { needsYouSpot } from "./needs-you-spot";
import { OverviewReview } from "./overview-review";

/** The desktop Needs you queue from Overview. Only the request changes as you step
 * through it. Opening the linked chat always takes you back to its project and machine. */
export function TaskDialog({
  active,
  keys,
  open,
  onDelivered,
  review,
  setReview,
  briefs,
  several,
  now,
  canEdit,
}: {
  active: PersonalTask & { source: Source | undefined };
  keys: string[];
  open: () => void;
  onDelivered: (result: "sent" | "queued") => void;
  review: ReviewState;
  setReview: (review: ReviewState | null) => void;
  briefs: ReadonlyMap<string, SupervisorBrief> | undefined;
  several: boolean;
  now: number;
  canEdit: boolean;
}) {
  const position = keys.indexOf(review.key);
  const opener = useRef<HTMLElement | null>(null);
  const close = () => setReview(null);
  // Measure the opening item over the workspace, then keep the arrows in place
  // when the request changes or the person opens the command details.
  const [spot, setSpot] = useState<ReturnType<typeof needsYouSpot> | null>(null);
  const node = useRef<HTMLDivElement | null>(null);
  // Whether it holds still now: once it moves on from the item it opened on (a step or an answer),
  // or the person does anything in it (showing a command, say).
  const stepped = useRef(false);
  const openedOn = useRef<string | null>(null);
  const activeKey = review.key;
  useEffect(() => {
    if (!activeKey) openedOn.current = null;
    else if (!openedOn.current) openedOn.current = activeKey;
    else if (openedOn.current !== activeKey) stepped.current = true;
  }, [activeKey]);
  const place = useCallback(() => {
    const element = node.current;
    if (!element) return;
    // Its whole height, its body unscrolled: the body's content, the composer and the gap between.
    const body = element.querySelector<HTMLElement>("[data-needs-you-popup]");
    const reply = element.querySelector<HTMLElement>("[data-needs-you-reply]");
    const height =
      (body?.scrollHeight ?? 0) +
      (reply ? reply.offsetHeight + (parseFloat(getComputedStyle(element).rowGap) || 0) : 0);
    setSpot(needsYouSpot(height, element.offsetWidth));
  }, []);
  const anchor = useCallback(
    (element: HTMLDivElement | null) => {
      node.current = element;
      stepped.current = false;
      if (element) place();
      else setSpot(null);
    },
    [place],
  );
  useEffect(() => {
    if (!spot) return;
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [spot, place]);
  // Centred, it stays centred while the item it opened on fills in (what the Supervisor says
  // arrives after it opens); once the person steps or acts in it, it holds still.
  const centred = !!spot;
  useEffect(() => {
    const body = node.current?.querySelector<HTMLElement>("[data-needs-you-popup]");
    if (!centred || !body) return;
    const observer = new ResizeObserver(() => {
      if (!stepped.current) place();
    });
    for (const child of body.children) observer.observe(child);
    return () => observer.disconnect();
  }, [centred, place]);
  const { agent, title } = active;
  const waiting = active.stage === "Needs you";
  const age = shortAge(agent.updatedAt, now);
  const brief = currentBrief(agent, briefs?.get(agent.id));
  return (
    <Dialog open onOpenChange={(visible) => !visible && close()}>
      <DialogContent
        aria-label={waiting ? "Review Needs you item" : "Task details"}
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
        ref={anchor}
        onPointerDownCapture={() => (stepped.current = true)}
        onKeyDownCapture={() => (stepped.current = true)}
        data-needs-you-dialog="centre"
        // Focus moves into the dialog as it mounts, while the first measurement is pending.
        style={
          spot
            ? ({
                "--needs-you-top": `${spot.top}px`,
                "--needs-you-most": `${spot.most}px`,
                left: `${spot.centre}px`,
              } as CSSProperties)
            : { opacity: 0 }
        }
        className="top-(--needs-you-top) max-h-(--needs-you-most) max-w-[480px] translate-y-0 gap-2 overflow-visible bg-transparent p-0 ring-0"
      >
        <DialogTitle className="sr-only">{waiting ? "Review Needs you item" : title}</DialogTitle>
        {/* Keep the measured dialog mounted when a step switches the responding daemon. */}
        <MachineScope source={active.source}>
          <div
            data-needs-you-popup=""
            className="chat-scroll min-h-0 overflow-y-auto overscroll-contain rounded-xl bg-popover px-5 pt-5 text-popover-foreground ring-1 ring-foreground/10"
          >
            {waiting ? (
              <OverviewReview
                row={active}
                workspace={several ? active.project : ""}
                brief={brief}
                canEdit={canEdit}
                waited={age === "now" ? "Waiting since just now" : `Waiting ${age}`}
                index={position}
                count={keys.length}
                onMove={(offset) => {
                  const key = keys[position + offset];
                  if (!key) return;
                  setReview({
                    key,
                    following: keys.slice(position + offset + 1),
                    direction: offset > 0 ? "next" : "previous",
                    order: review.order,
                  });
                }}
                step={review}
                onClose={close}
                onOpen={() => {
                  opener.current = null;
                  close();
                  open();
                }}
              />
            ) : (
              <div className="grid gap-3 pb-5">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="min-w-0 flex-1 truncate">
                    {active.project} · {active.stage} · {age}
                  </span>
                  <Button variant="ghost" size="icon-sm" aria-label="Close task" onClick={close}>
                    <X />
                  </Button>
                </div>
                <button
                  onClick={() => {
                    close();
                    open();
                  }}
                  className="text-left text-base font-semibold break-words hover:underline"
                >
                  {title}
                </button>
                <p className="line-clamp-6 text-ui wrap-anywhere whitespace-pre-wrap">
                  {brief?.reply || taskSummary(agent, brief) || "No session summary yet."}
                </p>
                <Button
                  className="justify-self-end"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    close();
                    open();
                  }}
                >
                  Open chat
                </Button>
              </div>
            )}
          </div>
          <TaskPrompt
            key={review.key}
            agent={agent}
            canEdit={canEdit}
            close={close}
            onDelivered={onDelivered}
          />
        </MachineScope>
      </DialogContent>
    </Dialog>
  );
}
