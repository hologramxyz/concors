import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { cn } from "cn";
import { useSupervisorName } from "./supervisor-identity";
import { ArrowUp } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { shortAge } from "@/lib/format-date";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import type { ReviewState } from "./needs-you-rows";
import { reviewTitle } from "./plain-status";
import { shortPaths } from "./card-path";
import { reviewKey, severalWorkspaces, type OverviewRow } from "./overview-model";
import { OverviewReview } from "./overview-review";
import { SupervisorMark } from "./supervisor-look";
import { needsYouSpot } from "./needs-you-spot";

/**
 * The review of what needs the person, as a dialog over the dimmed page (`needsYouSpot`): on the
 * Supervisor's page under its Needs you pill, elsewhere centred in the main content area. Opened
 * from a List
 * row or a Board card on that item, or from the Supervisor's Needs you count on the oldest. Its
 * previous and next step through the rest; once an item is answered it moves on to the next one
 * still waiting, and closes when none are left. Escape, its close button and the dimmed area close
 * it. Under it, as a surface of its own, a one-line composer with the Supervisor's avatar sends
 * the person's words to the Supervisor about this item.
 */
export function NeedsYouDialog({
  workspace,
  rows,
  review,
  setReview,
  names,
  now,
  several: shown,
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
  /**
   * Whether items from more than one workspace are on screen, the page's and the dialog's alike;
   * without it, whether what waits comes from more than one.
   */
  several?: boolean;
  canAsk: boolean;
  /** Sends the person's words to the Supervisor with the item's chat mentioned. */
  onSend: (agent: AgentInfo, text: string) => Promise<void>;
  onOpenAgent: (sessionId: string) => void;
}) {
  const supervisorName = useSupervisorName();
  const keys = rows.map(reviewKey);
  const position = review ? keys.indexOf(review.key) : -1;
  const active = rows[position];
  // Its workspace before the chat's name only when items from more than one are on screen, as on
  // the rows.
  const several = shown ?? severalWorkspaces(rows);
  const short = shortPaths(workspace, active?.agent);
  // An item answered while it shows gives way to the next one still waiting, or the first left
  // before it; with none left it closes.
  useLayoutEffect(() => {
    if (!review || position >= 0) return;
    const next = review.following.find((key) => keys.includes(key)) ?? keys[0];
    setReview(
      next
        ? {
            key: next,
            following: keys.slice(keys.indexOf(next) + 1),
            direction: "next",
            order: review.order,
          }
        : null,
    );
  });
  // One place, taken as it opens (see `needsYouSpot`): its top edge stays there while the person
  // steps between items, and only its height changes; a resized window places it again.
  const [spot, setSpot] = useState<{
    top: number;
    centre: number;
    most: number;
    from: string;
  } | null>(null);
  const node = useRef<HTMLDivElement | null>(null);
  // Whether it holds still now: once it moves on from the item it opened on (a step or an answer),
  // or the person does anything in it (showing a command, say).
  const stepped = useRef(false);
  const openedOn = useRef<string | null>(null);
  const activeKey = active ? reviewKey(active) : null;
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
    const at = needsYouSpot(height);
    const width = element.offsetWidth;
    // Out of the pill on the Supervisor's page, scaled from its middle; elsewhere from its centre.
    const from = at.pill
      ? `${Math.round(at.pill.x - (at.centre - width / 2))}px ${Math.round(at.pill.y - at.top)}px`
      : "";
    setSpot({ top: at.top, centre: at.centre, most: at.most, from });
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
  const centred = !!spot && !spot.from;
  useEffect(() => {
    const body = node.current?.querySelector<HTMLElement>("[data-needs-you-popup]");
    if (!centred || !body) return;
    const observer = new ResizeObserver(() => {
      if (!stepped.current) place();
    });
    for (const child of body.children) observer.observe(child);
    return () => observer.disconnect();
  }, [centred, place]);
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
        ref={anchor}
        onPointerDownCapture={() => (stepped.current = true)}
        onKeyDownCapture={() => (stepped.current = true)}
        data-needs-you-dialog={spot?.from ? "pill" : "centre"}
        style={
          spot
            ? ({
                "--needs-you-top": `${spot.top}px`,
                "--needs-you-most": `${spot.most}px`,
                left: `${spot.centre}px`,
                transformOrigin: spot.from || undefined,
              } as CSSProperties)
            : { visibility: "hidden" }
        }
        // The popup and its composer are two surfaces: the dialog itself draws neither.
        className={cn(
          "top-(--needs-you-top) max-h-(--needs-you-most) max-w-[480px] translate-y-0 gap-2 overflow-visible bg-transparent p-0 ring-0",
        )}
      >
        {/* Named for assistive tech without a second heading: the item's own title is the heading. */}
        <DialogTitle asChild>
          <span className="sr-only">Review Needs you item</span>
        </DialogTitle>
        <div
          data-needs-you-popup=""
          // Its bottom padding is its actions' own, which stay in view as the rest scrolls.
          className="chat-scroll min-h-0 overflow-y-auto overscroll-contain rounded-xl bg-popover px-5 pt-5 text-popover-foreground ring-1 ring-foreground/10"
        >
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
                  order: review?.order,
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
        </div>
        {active && (
          // Pinned under the popup, the chat composer's own surface in its one-line form: words
          // about this item go to the Supervisor with its chat mentioned.
          <form
            data-needs-you-reply=""
            className="shrink-0"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            {/* Its avatar on the popup's text edge: the popup's side padding, with a ring that takes
                no room for the border. Its look holds as it is clicked or typed in; reached with
                Tab, the ring takes the keyboard-focus colour. */}
            <div className="flex items-center gap-2 rounded-xl bg-background py-2 pr-2 pl-5 shadow-sm ring-1 ring-foreground/10 has-data-tab-focus:ring-ring">
              <SupervisorMark size={16} className="text-foreground" />
              <input
                id="needs-you-reply"
                aria-label={`Ask ${supervisorName} about this`}
                className="min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-muted-foreground disabled:opacity-50"
                value={reply}
                disabled={!canAsk || sending}
                placeholder={`Ask ${supervisorName} about this`}
                maxLength={15000}
                onChange={(event) => setReply(event.target.value)}
              />
              <button
                type="submit"
                aria-label={`Send to ${supervisorName}`}
                className="rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-30"
                disabled={!canAsk || sending || !reply.trim()}
              >
                <ArrowUp className="size-4" />
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-2 px-5 text-xs text-destructive">
                {error}
              </p>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
