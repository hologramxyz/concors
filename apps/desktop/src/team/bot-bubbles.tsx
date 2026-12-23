import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "cn";

import { AVATAR_COLUMN, bubbleText } from "./bubble-classes";
import { bubbleTime, dividerLabel } from "./bubble-time";
import { useToolbarPlace } from "./use-toolbar-place";

/**
 * Bubble chat in a bot conversation. A bot's replies are bubbles on the raised surface, left; your
 * own are in the bot's colour, right (OwnMessage). Each bubble has the 16px radius with the corner
 * next to its speaker at 8, padding 12 by 16, the 14px body, and is at most 70% of the 768 column
 * (the whole row on a phone). Replies in a row group: 4 between bubbles, 16 between groups. The
 * bot's 24px avatar sits beside the last bubble of its group, bottom-aligned. No meta rows: a
 * centred time divider starts each stretch (TimeDivider), and a message's own time shows only in
 * its toolbar (BubbleToolbar), which floats over the bubble and moves nothing. What a reply made
 * (cards, work lines) sits just under its bubble, aligned with the bubble's left edge.
 */

/** A bot's bubble: the raised surface, the corner next to the bot (bottom left) at 8. */
export function BotBubble({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-bot-bubble=""
      className={cn(
        "max-w-full min-w-0 rounded-ds-lg rounded-bl-ds-sm bg-surface-raised px-ds-4 py-ds-3",
        bubbleText,
        "[&_pre]:max-w-full",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Where a new stretch starts (the first message, a new day, an hour or more of quiet): its moment,
 * centred in the column, 12px secondary, with no lines.
 */
export function TimeDivider({ at, first = false }: { at: string; first?: boolean }) {
  return (
    <p
      data-time-divider=""
      className={cn("text-center text-xs text-fg-secondary", first ? "mb-ds-2" : "mt-ds-8 mb-ds-2")}
    >
      <time dateTime={at} title={new Date(at).toLocaleString()}>
        {dividerLabel(at)}
      </time>
    </p>
  );
}

/**
 * A message's toolbar: its time (12px secondary) and then its actions, 24px icon buttons on the
 * raised surface with the floating elevation and a 1px edge, radius 8. It floats above the bubble's
 * top-right corner, over the gap and the empty padding of the bubbles each side of it, so it covers no
 * words (useToolbarPlace), and takes no room, so nothing moves when it shows: on hover, keyboard focus or an open menu, and on a
 * touch screen after a long press (BubbleArticle); never by default.
 */
export function BubbleToolbar({
  side,
  at,
  children,
}: {
  side: "bot" | "own";
  at: string;
  children?: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useToolbarPlace(root);
  return (
    // A bubble narrower than its toolbar: the toolbar starts at the bubble's own side.
    <div
      className={cn(
        "pointer-events-none absolute bottom-[calc(100%-var(--ds-space-3))] z-10 flex w-max min-w-full justify-end",
        side === "own" ? "right-0" : "left-0",
      )}
    >
      <div
        ref={root}
        role="toolbar"
        aria-label="Message actions"
        data-bubble-toolbar=""
        data-message-toolbar=""
        className={cn(
          "flex items-center gap-px rounded-ds-sm bg-surface-raised p-0.5 whitespace-nowrap shadow-(--ds-shadow-floating) ring-1 ring-border-default",
          "opacity-0 transition-opacity duration-(--ds-motion-duration-fast) motion-reduce:transition-none",
          "group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 group-data-[toolbar-open]/msg:pointer-events-auto group-data-[toolbar-open]/msg:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 has-[[data-state=open]]:pointer-events-auto has-[[data-state=open]]:opacity-100",
        )}
      >
        <time
          dateTime={at}
          title={new Date(at).toLocaleString()}
          className="px-ds-1 text-xs text-fg-secondary tabular-nums"
        >
          {bubbleTime(at)}
        </time>
        {children}
      </div>
    </div>
  );
}

/**
 * A message in bubble chat. A touch screen has no hover, so a long press opens the message's
 * toolbar; a tap anywhere else closes it.
 */
export function BubbleArticle({ className, ...props }: ComponentProps<"article">) {
  const root = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const cancel = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };
  return (
    <article
      ref={root}
      data-toolbar-open={open || undefined}
      className={cn("group/msg relative", className)}
      onPointerDown={(event) => {
        if (event.pointerType === "mouse") return;
        cancel();
        start.current = { x: event.clientX, y: event.clientY };
        timer.current = window.setTimeout(() => setOpen(true), 450);
      }}
      onPointerMove={(event) => {
        const from = start.current;
        if (from && Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) cancel();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onContextMenu={(event) => {
        // A long press opens the toolbar, not the system's menu.
        if (open || start.current) event.preventDefault();
      }}
      {...props}
    />
  );
}

/**
 * One reply's row: the avatar slot (the avatar only beside a group's last bubble) and the bubble
 * with its floating toolbar, then what sits under it. `side="own"` sets it on the right with no
 * avatar.
 */
export function BubbleRow({
  side,
  first,
  last,
  avatar,
  bubble,
  toolbar,
  above,
  below,
  still = false,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  side: "bot" | "own";
  first: boolean;
  last: boolean;
  avatar?: ReactNode;
  bubble: ReactNode;
  toolbar?: ReactNode;
  above?: ReactNode;
  below?: ReactNode;
  /** It does not slide in when it mounts. */
  still?: boolean;
}) {
  const own = side === "own";
  return (
    <div
      data-bubble-row={side}
      data-first={first || undefined}
      data-last={last || undefined}
      className={cn(
        "flex min-w-0 flex-col",
        !still &&
          "motion-safe:animate-in motion-safe:duration-(--ds-motion-duration-base) motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1",
        own ? "items-end" : "items-stretch",
        first ? "mt-ds-4" : "mt-ds-1",
        className,
      )}
      {...props}
    >
      {above && <div className={cn(!own && AVATAR_COLUMN)}>{above}</div>}
      {own ? (
        // At most 70% of the column.
        <div
          data-message-box=""
          className="relative flex max-w-[70%] min-w-0 flex-col items-end max-sm:max-w-full"
        >
          {bubble}
          {toolbar}
        </div>
      ) : (
        <div className="flex min-w-0 items-end gap-ds-2">
          {/* Over the toolbars (z-10), so a toolbar or its shadow, shown beside it for the next
              bubble or under a short one, never paints across the avatar. */}
          <div aria-hidden="true" className="relative z-20 flex w-ds-6 shrink-0 justify-center">
            {last && avatar}
          </div>
          {/* At most 70% of the column. */}
          <div
            data-message-box=""
            className="relative flex max-w-[70%] min-w-0 flex-col items-start max-sm:max-w-full"
          >
            {bubble}
            {toolbar}
          </div>
        </div>
      )}
      {below && (
        <div
          className={cn(
            "flex min-w-0 flex-col",
            own ? "items-end" : cn("items-start", AVATAR_COLUMN),
          )}
        >
          {below}
        </div>
      )}
    </div>
  );
}

/**
 * The live status while a bot works and has said nothing yet: its working avatar in the avatar
 * column, under the last bubble, with no bubble of its own.
 */
export function BubbleWorking({ avatar, ...props }: ComponentProps<"div"> & { avatar: ReactNode }) {
  return (
    <div className="mt-ds-4 flex min-h-ds-6 items-center gap-ds-2" {...props}>
      {/* Over the toolbars, as a bubble's avatar is (BubbleRow). */}
      <div className="relative z-20 flex w-ds-6 shrink-0 justify-center">{avatar}</div>
    </div>
  );
}
