import { ChatVisibility } from "@/team/share-controls";
import { SessionAssignment } from "@/team/session-assignment";
import { useContext, useRef, useCallback, useEffect, useState, type CSSProperties } from "react";
import type { SupervisorBrief } from "@concors/protocol";
import { OpenTaskChat, TaskMachine, TaskOwner, TaskProject, type TaskOrigin } from "./task-labels";
import type { WorkspaceImage } from "@/workspace/use-project-icons";
import { TaskPreview } from "./task-markdown";
import { followUpDrafts, interruptedDrafts } from "./task-follow-ups";
import { TaskPrompt } from "./task-prompt";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { X } from "lucide-react";
import { MachineScope } from "@/machines/fleet";
import type { Source } from "@/machines/fleet-context";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { shortAge } from "@/lib/format-date";
import { groupForStage, taskSummary, taskTitle, currentBrief, type PersonalTask } from "./work";
import type { ReviewState } from "./task-review";
import { needsYouSpot } from "./needs-you-spot";
import { OverviewReview } from "./overview-review";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { TaskMedia } from "./task-media";
import { ReviewActions } from "./task-responses";
import { TaskNextSteps } from "./task-next-steps";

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
  projectImage,
  now,
  canEdit,
}: {
  active: PersonalTask & { source: Source | undefined; origin?: TaskOrigin | undefined };
  keys: string[];
  open: () => void;
  onDelivered: (result: "sent" | "queued") => void;
  review: ReviewState;
  setReview: (review: ReviewState | null) => void;
  briefs: ReadonlyMap<string, SupervisorBrief> | undefined;
  projectImage: WorkspaceImage | null;
  now: number;
  canEdit: boolean;
}) {
  const position = keys.indexOf(review.key);
  const opener = useRef<HTMLElement | null>(null);
  const prompt = useRef<HTMLTextAreaElement>(null);
  const writeFollowUp = () => prompt.current?.focus();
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
    // Count the inset composer and its bottom margin when centering the whole dialog.
    const body = element.querySelector<HTMLElement>("[data-needs-you-popup]");
    const reply = element.querySelector<HTMLElement>("[data-needs-you-reply]");
    const height =
      (body?.scrollHeight ?? 0) +
      (reply ? reply.offsetHeight + (parseFloat(getComputedStyle(reply).marginBottom) || 0) : 0);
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
  const waiting = active.stage === "Needs you";
  useEffect(() => {
    const body = node.current?.querySelector<HTMLElement>("[data-needs-you-popup]");
    if (!centred || !body) return;
    const observer = new ResizeObserver((entries) => {
      // An expanded review can grow in both directions. Keep queue navigation and typing steady.
      if (
        !stepped.current ||
        (!waiting && entries.some((entry) => entry.target.parentElement === body))
      )
        place();
    });
    for (const child of body.children) observer.observe(child);
    const reply = node.current?.querySelector("[data-needs-you-reply]");
    if (reply) observer.observe(reply);
    return () => observer.disconnect();
  }, [centred, waiting, place]);
  const { agent, origin } = active;
  const project = <TaskProject name={active.project} origin={origin} image={projectImage} />;
  const brief = currentBrief(agent, briefs?.get(agent.id));
  const title = taskTitle(active, brief);
  const owner = (
    <>
      <TaskOwner agent={agent} />
      <ChatVisibility
        key={"audience-" + review.key}
        sharedOnly
        machine={active.source?.host.machineId}
        sessionId={agent.id}
      />
      {canEdit && (
        <SessionAssignment
          key={review.key}
          agent={agent}
          machineId={active.source?.host.machineId}
          title={title}
        />
      )}
    </>
  );
  const machine = origin && <TaskMachine origin={origin} />;
  const age = shortAge(agent.updatedAt, now);
  const finished = active.stage === "Ready for review" || active.stage === "Done";
  const task = finished ? brief?.task : undefined;
  const steps = finished ? brief?.nextSteps : undefined;
  const drafts = !canEdit ? [] : finished ? followUpDrafts(brief) : interruptedDrafts(agent, brief);
  const [choice, setChoice] = useState<{ key: string; id: string | null }>();
  const [nextStepActions, setNextStepActions] = useState<HTMLSpanElement | null>(null);
  const pick = (id: string | null) => setChoice({ key: review.key, id });
  const chosen = steps?.find(
    ({ id }) => id === (choice?.key === review.key ? choice.id : brief?.recommendedStepId),
  );
  const summary = task?.summary || brief?.reply || taskSummary(agent, brief);
  const headline = task?.oneLiner || title;
  const openChat = () => {
    opener.current = null;
    close();
    open();
  };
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
        className="top-(--needs-you-top) max-h-(--needs-you-most) max-w-[480px] translate-y-0 gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">{waiting ? "Review Needs you item" : title}</DialogTitle>
        {/* Keep the measured dialog mounted when a step switches the responding daemon. */}
        <MachineScope source={active.source}>
          <div
            data-needs-you-popup=""
            className="chat-scroll relative min-h-0 overflow-y-auto overscroll-contain px-ds-6 pt-ds-6"
          >
            {waiting ? (
              <OverviewReview
                row={active}
                project={project}
                owner={owner}
                machine={machine}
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
                onOpen={openChat}
                draftActions={
                  drafts.length ? <span ref={setNextStepActions} className="contents" /> : null
                }
              />
            ) : (
              <div className="grid gap-ds-3">
                <div className="sticky top-0 z-10 -mx-ds-6 flex min-h-(--ds-size-control) items-center gap-ds-1 bg-(--ds-glass-solid) px-ds-6 text-xs text-fg-secondary">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-ds-2 gap-y-ds-1 sm:gap-x-ds-3">
                    {project}
                    {owner}
                    {machine}
                    {active.stage !== "Ready for review" && (
                      <span>{groupForStage[active.stage]}</span>
                    )}
                    <time className="tabular-nums" dateTime={agent.updatedAt}>
                      {age}
                    </time>
                  </div>
                  <OpenTaskChat onOpen={openChat} />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Close task"
                    className="-mr-ds-1"
                    onClick={close}
                  >
                    <X />
                  </Button>
                </div>
                <button
                  type="button"
                  onClick={openChat}
                  className="rounded-ds-sm text-left ds-page-title wrap-anywhere text-fg-primary outline-none hover:underline focus-visible:ring-1 focus-visible:ring-focus"
                >
                  {headline}
                </button>
                {headline !== title && (
                  <p className="text-xs wrap-anywhere text-fg-secondary">{title}</p>
                )}
                {summary && summary !== headline ? (
                  <TaskPreview key={review.key} text={summary} />
                ) : !summary ? (
                  <EmptyState compact inset="flush" title="No session summary yet" />
                ) : null}
                <TaskMedia key={agent.id} agent={agent} names={task?.attachmentNames} />
                {steps && (
                  <TaskNextSteps
                    steps={steps}
                    recommended={brief?.recommendedStepId}
                    selected={chosen?.id}
                    onSelect={pick}
                    onOther={() => {
                      pick(null);
                      writeFollowUp();
                    }}
                    canEdit={canEdit}
                  />
                )}
                {/* Keep local draft actions visible on long results. Confirm stays below the choices it sends. */}
                <ReviewActions alignStart={drafts.length > 0} sticky={!steps}>
                  {drafts.length > 0 && <span ref={setNextStepActions} className="contents" />}
                  {active.stage === "Ready for review" &&
                    agent.attention?.kind === "done" &&
                    !agent.attention.seen && (
                      <DismissReview
                        key={agent.attention.id}
                        sessionId={agent.id}
                        attentionId={agent.attention.id}
                        canEdit={canEdit}
                        secondary={!!steps || drafts.length > 0}
                        onDismissed={() => {
                          // A late acknowledgement must not close a different task.
                          if (node.current) close();
                        }}
                      />
                    )}
                  {active.stage === "Working" && canEdit && (
                    <Button onClick={writeFollowUp}>Write follow-up</Button>
                  )}
                  {steps && <span ref={setNextStepActions} className="contents" />}
                </ReviewActions>
              </div>
            )}
          </div>
          <TaskPrompt
            key={review.key}
            promptRef={prompt}
            agent={agent}
            canEdit={canEdit}
            close={close}
            onDelivered={onDelivered}
            drafts={drafts}
            nextStepReply={chosen?.reply}
            nextStepActions={steps || drafts.length ? nextStepActions : null}
          />
        </MachineScope>
      </DialogContent>
    </Dialog>
  );
}

function DismissReview({
  sessionId,
  attentionId,
  canEdit,
  secondary,
  onDismissed,
}: {
  sessionId: string;
  attentionId: string;
  canEdit: boolean;
  secondary: boolean;
  onDismissed: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const state = connection?.state;
  const supported =
    state?.status === "ready" && state.daemon.capabilities?.includes("agent-attention");
  const dismissReview = async () => {
    if (!connection || !supported || !canEdit || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await connection.requestAgent(
        { kind: "seen", sessionId, attentionId },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
      onDismissed();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not dismiss this review.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  if (state?.status === "ready" && !supported) return null;
  return (
    <>
      <Button
        variant={secondary ? "outline" : "default"}
        disabled={!supported || !canEdit || busy}
        title="Move to Closed"
        onClick={() => void dismissReview()}
      >
        Dismiss
      </Button>
      {error && (
        <p role="alert" className="basis-full text-xs wrap-anywhere text-status-danger">
          {error}
        </p>
      )}
    </>
  );
}
