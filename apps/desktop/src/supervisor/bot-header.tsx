import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Popover } from "radix-ui";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { Badge } from "@/components/ui/badge";
import { BotIcon } from "./bot-icon";
import { botShape } from "./bot-shapes";
import { needsYouLine, type ReviewState } from "./needs-you-rows";
import { NeedsText } from "./overview";
import { reviewKey, type OverviewRow } from "./overview-model";
import { OverviewReview } from "./overview-review";

/**
 * A Supervisor's mark and name, centred over its chat, with what waits on the person under them.
 * Pressing it opens the review card under it.
 */
export function BotHeader({
  workspace,
  botId,
  count,
  open,
  onPress,
  anchor,
  working = false,
}: {
  workspace: WorkspaceSnapshot | null;
  botId: string | null;
  /** Its conversation is working, so its eyes glance from side to side. */
  working?: boolean;
  count: number;
  open: boolean;
  /** Absent when there is no card to open: nothing waits, or on a phone. */
  onPress: (() => void) | undefined;
  anchor: RefObject<HTMLElement | null>;
}) {
  const name = (botId && workspace?.bots?.find((bot) => bot.id === botId)?.name) || "Supervisor";
  const content = (
    <>
      <span className="flex max-w-full min-w-0 items-center gap-2">
        <BotIcon
          shape={botShape(workspace, botId)}
          animate
          working={working}
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <Badge variant="outline" className="min-w-0 bg-background">
          <span className="truncate">{name}</span>
        </Badge>
      </span>
      {count > 0 && (
        <span data-bot-needs-you="" className="text-xs text-destructive tabular-nums">
          {needsYouLine(count)}
        </span>
      )}
    </>
  );
  const layout = "flex max-w-full min-w-0 flex-col items-center gap-1 rounded-md px-2 py-1";
  return (
    <div className="flex shrink-0 justify-center px-4 pt-3 pb-1">
      {onPress ? (
        <button
          ref={anchor as RefObject<HTMLButtonElement>}
          type="button"
          data-bot-header=""
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={count ? `${name}, ${needsYouLine(count)}` : name}
          onClick={onPress}
          className={`${layout} outline-none focus-visible:ring-2 focus-visible:ring-ring`}
        >
          {content}
        </button>
      ) : (
        <div ref={anchor as RefObject<HTMLDivElement>} data-bot-header="" className={layout}>
          {content}
        </div>
      )}
    </div>
  );
}

/**
 * The review card for a Supervisor's Needs you items, under its centred header and over its chat:
 * opened from the header on the oldest item, or from an Overview row on that row's. Its previous
 * and next step through the rest. It never reaches the composer; past that it scrolls inside.
 */
export function HeaderReview({
  rows,
  review,
  setReview,
  anchor,
  trigger,
  column,
  names,
  askLabel,
  canAsk,
  onAsk,
  onOpenAgent,
}: {
  rows: OverviewRow[];
  review: ReviewState | null;
  setReview: (next: ReviewState | null) => void;
  anchor: RefObject<HTMLElement | null>;
  /** What opened the card, which takes focus back when it closes. */
  trigger: RefObject<HTMLElement | null>;
  /** The chat column: the card is never wider than it, nor reaches its composer. */
  column: RefObject<HTMLDivElement | null>;
  names: ReadonlyMap<string, string>;
  askLabel: string;
  canAsk: boolean;
  onAsk: (agent: AgentInfo, quote?: string) => void;
  onOpenAgent: (sessionId: string) => void;
}) {
  const keys = rows.map(reviewKey);
  const position = review ? keys.indexOf(review.key) : -1;
  const active = rows[position];
  // An item answered while it shows gives way to the next one still waiting.
  useLayoutEffect(() => {
    if (!review || position >= 0) return;
    const next = review.following.find((key) => keys.includes(key));
    setReview(next ? { key: next, following: keys.slice(keys.indexOf(next) + 1) } : null);
  });
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const reviewing = !!review;
  useLayoutEffect(() => {
    const element = column.current;
    if (!reviewing || !element) return;
    const measure = () => {
      const box = element.getBoundingClientRect();
      const composer = element.querySelector("textarea[data-agent-composer]")?.closest("form");
      const top = (anchor.current?.getBoundingClientRect().bottom ?? box.top) + 8;
      const bottom = (composer?.getBoundingClientRect().top ?? box.bottom) - 8;
      setRoom({ width: box.width, height: Math.max(120, bottom - top) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [reviewing, column, anchor]);
  const returnFocus = useRef(true);
  const close = () => setReview(null);
  return (
    <Popover.Root open={!!active} onOpenChange={(next) => !next && close()}>
      <Popover.Anchor virtualRef={anchor as RefObject<HTMLElement>} />
      <Popover.Portal>
        <Popover.Content
          aria-label="Review Needs you item"
          side="bottom"
          align="center"
          sideOffset={8}
          avoidCollisions={false}
          onOpenAutoFocus={() => {
            returnFocus.current = true;
          }}
          onInteractOutside={(event) => {
            // The header and the Overview's rows choose what the card shows themselves.
            if (
              event.target instanceof Element &&
              event.target.closest("[data-overview-needs-row], [data-bot-header]")
            )
              event.preventDefault();
            else returnFocus.current = false;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const element = trigger.current;
            if (returnFocus.current && element?.isConnected) element.focus();
          }}
          // Up to 480px, short of the chat's edges, and never down over its composer.
          style={
            room
              ? {
                  maxWidth: `min(calc(100vw - 2rem), ${room.width - 32}px)`,
                  maxHeight: `${room.height}px`,
                }
              : undefined
          }
          className="chat-scroll z-50 flex w-[480px] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto rounded-xl border bg-popover p-5 text-popover-foreground shadow-lg outline-none"
        >
          {active && (
            <OverviewReview
              row={active}
              workspace={names.get(active.agent.projectId) ?? ""}
              sentence={
                active.needs?.action === "Queue paused"
                  ? "Queue paused"
                  : active.needs && (
                      <NeedsText
                        // A failure's title is its whole error, which the card then says nowhere else.
                        needs={
                          active.needs.action === "Failed" && active.agent.error
                            ? { ...active.needs, text: active.agent.error.trim() }
                            : active.needs
                        }
                        short={(path) => path}
                        dot={false}
                        title
                      />
                    )
              }
              index={position}
              count={keys.length}
              onMove={(offset) => {
                const key = keys[position + offset];
                if (key) setReview({ key, following: keys.slice(position + offset + 1) });
              }}
              onClose={close}
              onOpen={() => {
                returnFocus.current = false;
                close();
                onOpenAgent(active.agent.id);
              }}
              askLabel={askLabel}
              onAsk={(quote) => {
                returnFocus.current = false;
                close();
                onAsk(active.agent, quote);
              }}
              canAsk={canAsk}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
