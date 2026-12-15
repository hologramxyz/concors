import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";

import { bubbleText } from "./bubble-classes";

/**
 * Bubble chat in a bot conversation. A bot's replies are bubbles on the raised surface, left; your
 * own are in the bot's colour, right (OwnMessage). Each bubble has the 16px radius with the corner
 * next to its speaker at 8, padding 12 by 16, the 14px body, and is at most 70% of the 768 column
 * (the whole row on a phone). Replies in a row group: 4 between bubbles, 16 between groups. The
 * bot's 24px avatar sits beside the last bubble of its group, bottom-aligned; above the first, the
 * time alone (the Agent header already names the bot). What a reply made (cards, work lines) and
 * its actions sit just under its bubble, aligned with the bubble's left edge.
 */

/** The bubble column's offset from the row's edge: the 24px avatar and the 8 beside it. */
const AVATAR_COLUMN = "pl-ds-8";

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

/** The time above a group's first bubble: 12px, secondary. */
export function BubbleTime({ at, className }: { at: string; className?: string }) {
  return (
    <time dateTime={at} className={cn("mb-ds-1 block text-xs text-fg-secondary", className)}>
      {new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
    </time>
  );
}

/**
 * One reply's row: the time above a group's first bubble, the avatar slot (the avatar only beside
 * a group's last bubble) and the bubble, then what sits under it. `side="own"` sets it on the right
 * with no avatar.
 */
export function BubbleRow({
  side,
  first,
  last,
  at,
  avatar,
  bubble,
  above,
  below,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  side: "bot" | "own";
  first: boolean;
  last: boolean;
  at?: string | undefined;
  avatar?: ReactNode;
  bubble: ReactNode;
  above?: ReactNode;
  below?: ReactNode;
}) {
  const own = side === "own";
  return (
    <div
      data-bubble-row={side}
      data-first={first || undefined}
      data-last={last || undefined}
      className={cn(
        "flex min-w-0 flex-col motion-safe:animate-in motion-safe:duration-(--ds-motion-duration-enter) motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1",
        own ? "items-end" : "items-stretch",
        first ? "mt-ds-4" : "mt-ds-1",
        className,
      )}
      {...props}
    >
      {above && <div className={cn(!own && AVATAR_COLUMN)}>{above}</div>}
      {first && at && <BubbleTime at={at} className={cn(!own && AVATAR_COLUMN)} />}
      {own ? (
        bubble
      ) : (
        <div className="flex min-w-0 items-end gap-ds-2">
          <div aria-hidden="true" className="flex w-ds-6 shrink-0 justify-center">
            {last && avatar}
          </div>
          {/* At most 70% of the column. */}
          <div className="flex max-w-[70%] min-w-0 flex-col items-start max-sm:max-w-full">
            {bubble}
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
      <div className="flex w-ds-6 shrink-0 justify-center">{avatar}</div>
    </div>
  );
}
