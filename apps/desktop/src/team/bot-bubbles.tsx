import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { cn } from "cn";

import { AVATAR_COLUMN, bubbleText, ONE_LINE_BUBBLE } from "./bubble-classes";
import { bubbleTime, dividerLabel } from "./bubble-time";
import { useToolbarPlace } from "./use-toolbar-place";
import { useReducedMotion } from "./bot-character-support";
import { useBubbleGrow } from "./bubble-grow";
import { useFreshText } from "./fresh-text";
import { usePacedText } from "./paced-text";
import type { WorkingLoaderKind } from "./working-face";
import { WorkingStatus } from "./working-status";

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

/**
 * A row arriving at the foot of the chat: a short fade as it rises from just below its place
 * (`base`, `out`). Reduced motion: it is simply there.
 *
 * The length is the animation's own (`animation-duration-*`), not `duration-*`, which would also give
 * the element a transition of that length on every property: a streaming bubble's size would then
 * lag behind its words.
 */
export const ARRIVE =
  "motion-safe:animate-in motion-safe:animation-duration-(--ds-motion-duration-base) motion-safe:ease-ds-out motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1";

/** At most this long, the dots wait for their avatar: a character that never draws holds nothing. */
const AVATAR_WAIT = 1000;

/**
 * The working row's dots wait for its avatar. A bot's 3D character is blank until its material has
 * loaded, a moment after the row mounts, and dots beside an empty space read as arriving first: so
 * the dots stay hidden (keeping their room) until the avatar in their row has something to show, its
 * character ready or its still glyph drawn. A ref callback for the dots' box.
 */
function holdForAvatar(status: HTMLElement | null) {
  const row = status?.closest<HTMLElement>("[data-bubble-row]") ?? status?.parentElement;
  const avatar = row?.querySelector<HTMLElement>("[data-bot-avatar]");
  if (!status || !avatar) return;
  // A character says whether its material is ready; without one, the still glyph is drawn at once.
  const blank = () => {
    const status = avatar
      .querySelector("[data-material-status]")
      ?.getAttribute("data-material-status");
    return status ? status === "loading" : !avatar.querySelector("svg");
  };
  if (!blank()) return;
  status.style.visibility = "hidden";
  const show = () => {
    status.style.visibility = "";
    observer.disconnect();
    window.clearTimeout(timer);
  };
  const observer = new MutationObserver(() => {
    if (!blank()) show();
  });
  observer.observe(avatar, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["data-material-status"],
  });
  const timer = window.setTimeout(show, AVATAR_WAIT);
  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
  };
}

/**
 * A reply's bubble taking the working row's place: the same fade and rise, but only once the dots
 * have faded out (`quick-out`), in the rest of the entrance's `base` (`fast`), so the dots and the
 * reply's first letters never share a frame and the hand-over is no longer than an entrance.
 *
 * The delay is the animation's own (`--tw-animation-delay`), not `delay-*`, which would also delay
 * every change of the bubble's size by as much: its height would no longer ease as its words come.
 */
const HAND_OVER =
  "motion-safe:animate-in motion-safe:[--tw-animation-delay:var(--ds-motion-duration-quick-out)] motion-safe:animation-duration-(--ds-motion-duration-fast) motion-safe:fill-mode-backwards motion-safe:ease-ds-out motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1";

/**
 * A reply that takes the working row's place in a row of its own, the moment it is stored. Its avatar
 * is the one that was working, already there, so only what is beside it arrives. `into` is how far
 * (ms) its hand-over from the dots had got while it was still being written: the stored row carries
 * on from exactly there, on the same delay and length, so a reply stored before its first words had
 * faded in still fades in. Without it nothing was on screen but the dots, and it arrives whole.
 */
export interface TakesOver {
  into?: number | undefined;
}

function takeOver({ into }: TakesOver) {
  if (into === undefined) return { className: ARRIVE };
  const left = `calc(var(--ds-motion-duration-quick-out) - ${Math.round(into)}ms)`;
  return { className: HAND_OVER, style: { "--tw-animation-delay": left } as CSSProperties };
}

/**
 * A working row's entrance: the fade and rise of a message (ARRIVE), held back `after` ms so it
 * starts once your message's own entrance has finished. Decided when the row mounts and kept, so a
 * later render never restarts it. Without `after` (a conversation opened while its bot works), the
 * row is simply there.
 */
function useArrival(after: number | undefined) {
  const [delay] = useState(after);
  return delay === undefined
    ? {}
    : {
        className: ARRIVE,
        style: { animationDelay: `${Math.round(delay)}ms`, animationFillMode: "backwards" },
      };
}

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
 * A reply written as chat, in its bubbles (reply-parts.ts), 4 apart as a group's are. The wrapper
 * holds the message's text for its row; each bubble holds one paragraph.
 */
export function BubbleParts({
  parts,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & { parts: ReactNode[] }) {
  return (
    <div
      className={cn("flex max-w-full min-w-0 flex-col items-start gap-ds-1", className)}
      {...props}
    >
      {parts.map((part, index) => (
        <BotBubble key={index}>{part}</BotBubble>
      ))}
    </div>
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
  takesOver,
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
  /** A bot's reply in the place of the row it was working in: its avatar holds still (TakesOver). */
  takesOver?: TakesOver | undefined;
}) {
  const own = side === "own";
  const entrance = takesOver && !still ? takeOver(takesOver) : undefined;
  return (
    <div
      data-bubble-row={side}
      data-first={first || undefined}
      data-last={last || undefined}
      className={cn(
        "flex min-w-0 flex-col",
        !still && !entrance && ARRIVE,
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
            className={cn(
              "relative flex max-w-[70%] min-w-0 flex-col items-start max-sm:max-w-full",
              entrance?.className,
            )}
            style={entrance?.style}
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
            entrance?.className,
          )}
          style={entrance?.style}
        >
          {below}
        </div>
      )}
    </div>
  );
}

/**
 * The live status while a bot works and has said nothing yet: its working avatar in the avatar
 * column, under the last bubble, with the dots beside it (and what it is doing, when the turn says).
 */
export function BubbleWorking({
  avatar,
  status,
  loader,
  arriveAfter,
  className,
  ...props
}: ComponentProps<"div"> & {
  avatar: ReactNode;
  status?: string | undefined;
  /** How the dots move: what the turn is doing (working-face.ts). */
  loader?: WorkingLoaderKind | undefined;
  /** Arrives like a message, this many ms from now (useArrival). */
  arriveAfter?: number | undefined;
}) {
  const arrival = useArrival(arriveAfter);
  return (
    // As tall as a one-line reply, the avatar at its foot: where the reply's avatar will be.
    <div
      className={cn("mt-ds-4 flex min-w-0 items-end gap-ds-2", arrival.className, className)}
      style={arrival.style}
      {...props}
    >
      {/* Over the toolbars, as a bubble's avatar is (BubbleRow). */}
      <div className="relative z-20 flex w-ds-6 shrink-0 justify-center">{avatar}</div>
      <div ref={holdForAvatar} className={cn("flex min-w-0 items-center", ONE_LINE_BUBBLE)}>
        <WorkingStatus label={status} loader={loader} />
      </div>
    </div>
  );
}

/**
 * A bot's reply as it is written, from the moment you send until its last word, in one row that
 * stays mounted throughout so its avatar never jumps or starts again:
 *
 * - while the bot has said nothing, the working status (BubbleWorking's dots, and words when the
 *   turn has them) beside the avatar;
 * - once the first words arrive, the status hands over in place: the dots fade out where they are as
 *   the bubble fades and rises in from the same spot, growing out of the status's size;
 * - while words stream, the bubble grows to fit them (useBubbleGrow) and each new run of words
 *   fades in from dim (useFreshText). What is already shown never changes.
 *
 * - a reply written as chat (reply-parts.ts) is drawn in its bubbles as they come: the paragraphs
 *   already finished above (`earlier`), each new one arriving as its own bubble (`paragraph`);
 * - while a tool runs after its first words (`working`), what it is doing shows under them, beside
 *   the avatar, as the dots did before.
 *
 * Reduced motion: the bubble replaces the status at once, at its size, and words simply appear.
 */
export function BubbleLive({
  avatar,
  status,
  loader,
  text,
  paced = false,
  id,
  fromStart = false,
  arriveAfter,
  grouped = false,
  fresh = false,
  earlier,
  paragraph = 0,
  working,
  children,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  avatar: ReactNode;
  status?: string | undefined;
  /**
   * It follows the bot's own message in one group (a personal bot's checklist): 4 above it, not 16,
   * as the reply will have once it is stored with that group, so nothing moves when it is.
   */
  grouped?: boolean;
  /**
   * It is new to a conversation already on screen, so a row that mounts with words in it (they came
   * with the news of the turn) arrives too.
   */
  fresh?: boolean;
  /** How the dots move while it works (working-face.ts): a personal bot's turn says. */
  loader?: WorkingLoaderKind | undefined;
  /** The row arrives like a message, this many ms from now (useArrival). */
  arriveAfter?: number | undefined;
  /** The reply's words so far; empty while it works. */
  text: string;
  /** The reply's finished bubbles, above the one being written. */
  earlier?: ReactNode;
  /** Which of the reply's bubbles is being written: a new one arrives on its own. */
  paragraph?: number;
  /** What it is doing while a tool runs after its first words; undefined while it writes. */
  working?: string | undefined;
  /**
   * Write the words out at a steady pace (usePacedText), for a reply that can come whole or in
   * large pieces: a personal bot's. Otherwise they are shown as they come.
   */
  paced?: boolean | undefined;
  /** The reply, when its stored bubble carries on writing where this one was (usePacedText). */
  id?: string | undefined;
  /**
   * The reply is new here, so it is written from its first word even when this row is mounted
   * with it already whole (the row's dots were on screen in an earlier mount).
   */
  fromStart?: boolean | undefined;
  /** Draws those words as far as they have been written. */
  children?: (written: string) => ReactNode;
}) {
  const reduced = useReducedMotion();
  const statusRef = useRef<HTMLDivElement>(null);
  const talking = !!text;
  // A reply already being written when the conversation opened is simply there; one that takes over
  // from this row's own dots, or that is new here, arrives.
  const [arrives] = useState(!talking || fresh);
  // Its first words may be several paragraphs at once. Those bubbles take the dots' place together,
  // as one bubble does; only a paragraph that starts later arrives on its own.
  const [opening, setOpening] = useState(paragraph);
  const together = arrives && opening > 0;
  // The status stays a moment after the first words, to fade out under the arriving bubble.
  const [leaving, setLeaving] = useState(false);
  const [wasTalking, setWasTalking] = useState(talking);
  if (talking !== wasTalking) {
    setWasTalking(talking);
    setLeaving(talking && !reduced);
    setOpening(paragraph);
  }
  const showStatus = !talking || leaving;
  const arrival = useArrival(arriveAfter);
  return (
    <div
      data-bubble-row="bot"
      data-first={grouped ? undefined : ""}
      data-last=""
      className={cn(
        "flex min-w-0 flex-col",
        grouped ? "mt-ds-1" : "mt-ds-4",
        arrival.className,
        className,
      )}
      style={arrival.style}
      {...props}
    >
      <div className="flex min-w-0 items-end gap-ds-2">
        <div aria-hidden="true" className="relative z-20 flex w-ds-6 shrink-0 justify-center">
          {avatar}
        </div>
        <div
          data-message-box=""
          className="relative flex max-w-[70%] min-w-0 flex-col items-start max-sm:max-w-full"
        >
          {/* First, and the bubble positioned: it covers the dots as they fade out under it. */}
          {showStatus && (
            <div
              ref={(element) => {
                statusRef.current = element;
                return holdForAvatar(element);
              }}
              data-live-status={talking ? "leaving" : ""}
              className={cn(
                "flex max-w-full min-w-0 items-center",
                ONE_LINE_BUBBLE,
                talking
                  ? "pointer-events-none absolute bottom-0 left-0 animate-out ease-ds-in animation-duration-(--ds-motion-duration-quick-out) fade-out-0 fill-mode-forwards"
                  : undefined,
              )}
              onAnimationEnd={(event) => {
                if (talking && event.target === event.currentTarget) setLeaving(false);
              }}
            >
              {/* The reply's first words take the status's place: its words go at once, so they
                  are never drawn under the reply's, and only the dots fade out. */}
              <WorkingStatus label={status} loader={loader} wordless={talking} />
            </div>
          )}
          {talking && earlier && (
            <div className={cn("flex w-full min-w-0 flex-col items-start", together && HAND_OVER)}>
              {earlier}
            </div>
          )}
          {talking &&
            (paced ? (
              <WrittenBubble
                from={statusRef}
                text={text}
                id={id}
                arrive={arrives}
                fromStart={arrives || fromStart}
              >
                {(written) => children?.(written)}
              </WrittenBubble>
            ) : (
              <LiveBubble
                key={paragraph}
                // The first bubble grows out of the dots; a later one arrives below the last.
                from={paragraph ? undefined : statusRef}
                text={text}
                arrive={paragraph ? !(together && paragraph === opening) : arrives}
                className={cn(
                  paragraph && "mt-ds-1",
                  together && paragraph === opening && HAND_OVER,
                )}
              >
                {children?.(text)}
              </LiveBubble>
            ))}
          {talking && working !== undefined && (
            <div
              data-live-working=""
              className={cn(
                "mt-ds-1 flex max-w-full min-w-0 items-center",
                ARRIVE,
                ONE_LINE_BUBBLE,
              )}
            >
              <WorkingStatus label={working || status} loader={loader} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A stored reply's bubble: LiveBubble, with what the reply grows by written out (usePacedText).
 * `fromStart` is for a reply that arrives whole, which is written from its first word. `children`
 * draws the text as far as it has been written.
 */
export function WrittenBubble({
  text,
  fromStart = false,
  id,
  children,
  ...props
}: Omit<ComponentProps<typeof LiveBubble>, "children"> & {
  fromStart?: boolean;
  id?: string | undefined;
  children: (written: string) => ReactNode;
}) {
  const written = usePacedText(text, fromStart, id);
  return (
    <LiveBubble text={written.text} reply={id} {...props}>
      {children(written.text)}
    </LiveBubble>
  );
}

/**
 * The bubble of a reply being written: it grows with its words and fades the new ones in. `arrive`
 * adds the bubble's own fade and rise, for a bubble that arrives on its own in a row already there
 * (BubbleLive's hand-over); `from` is what it grows out of.
 */
export function LiveBubble({
  from,
  text,
  reply,
  arrive = false,
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  from?: RefObject<HTMLElement | null> | undefined;
  text: string;
  /** The reply's id, when its bubble is drawn again elsewhere on the way (useBubbleGrow). */
  reply?: string | undefined;
  arrive?: boolean;
}) {
  const { bubble, content } = useBubbleGrow(text, from, reply);
  useFreshText(content, text);
  return (
    <BotBubble
      ref={bubble}
      data-live-bubble=""
      // Positioned, so it paints over the absolutely placed status it hands over from.
      className={cn("relative", arrive && (from ? HAND_OVER : ARRIVE), className)}
      {...props}
    >
      <div ref={content}>{children}</div>
    </BotBubble>
  );
}
