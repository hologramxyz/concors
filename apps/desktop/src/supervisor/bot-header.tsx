import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Popover } from "radix-ui";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { BotIcon } from "./bot-icon";
import { botShape } from "./bot-shapes";
import { needsYouLine, type ReviewState } from "./needs-you-rows";
import { NeedsText } from "./overview";
import { reviewKey, type OverviewRow } from "./overview-model";
import { OverviewReview } from "./overview-review";

/**
 * A bot's avatar, floating centred over the top of its chat, and under it a small card with its
 * name and what waits on the person. Messages scroll beneath it; the page gives the timeline room
 * for it at the top (see `onHeight`).
 */
export function BotHeader({
  workspace,
  botId,
  count,
  open,
  onNeedsYou,
  onSettings,
  onHeight,
  anchor,
  working = false,
}: {
  workspace: WorkspaceSnapshot | null;
  botId: string | null;
  /** Its conversation is working, so its eyes glance from side to side. */
  working?: boolean;
  count: number;
  /** The review opened from the Needs you line is showing. */
  open: boolean;
  /** Opens the review of what waits; absent on a phone. */
  onNeedsYou: (() => void) | undefined;
  /** Opens the bot's settings from its avatar or name; absent for the original Supervisor. */
  onSettings?: (() => void) | undefined;
  /** Its height, for the room the timeline leaves at its top. */
  onHeight: (height: number) => void;
  anchor: RefObject<HTMLElement | null>;
}) {
  const name = (botId && workspace?.bots?.find((bot) => bot.id === botId)?.name) || "Supervisor";
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => onHeight(element.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [onHeight]);
  const avatar = (
    <BotIcon
      shape={botShape(workspace, botId)}
      animate
      working={working}
      className="size-[40px] shrink-0 text-foreground"
      aria-hidden="true"
    />
  );
  const press = "rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div
      ref={root}
      data-bot-header=""
      className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center px-4 pt-3"
    >
      <div className="pointer-events-auto flex max-w-full min-w-0 flex-col items-center gap-1.5">
        {onSettings ? (
          <button
            type="button"
            aria-label={`${name} settings`}
            onClick={onSettings}
            className={press}
          >
            {avatar}
          </button>
        ) : (
          avatar
        )}
        <div
          ref={anchor as RefObject<HTMLDivElement>}
          className="flex max-w-full min-w-0 flex-col items-center rounded-lg border bg-popover px-3 py-1 text-popover-foreground shadow-md"
        >
          {onSettings ? (
            // The avatar is the control people and assistive tech reach; the name is a second
            // place to click, out of the Tab order, so the page has one "<name>" button: its row.
            <button
              type="button"
              data-bot-name=""
              tabIndex={-1}
              aria-hidden="true"
              onClick={onSettings}
              className={`max-w-full truncate text-sm font-medium ${press}`}
            >
              {name}
            </button>
          ) : (
            <span data-bot-name="" className="max-w-full truncate text-sm font-medium">
              {name}
            </span>
          )}
          {count > 0 &&
            (onNeedsYou ? (
              <button
                type="button"
                data-bot-needs-you=""
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={onNeedsYou}
                className={`text-xs text-destructive tabular-nums ${press}`}
              >
                {needsYouLine(count)}
              </button>
            ) : (
              <span data-bot-needs-you="" className="text-xs text-destructive tabular-nums">
                {needsYouLine(count)}
              </span>
            ))}
        </div>
      </div>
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
              event.target.closest("[data-overview-needs-row], [data-bot-needs-you]")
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
