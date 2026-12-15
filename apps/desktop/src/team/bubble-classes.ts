import { cn } from "cn";

/** The 14px body of a bubble (team/bot-bubbles.tsx), its code blocks at the bubble's full width. */
export const bubbleText =
  "text-[length:var(--ds-font-size-14)] leading-(--ds-font-leading-14) break-words";

/**
 * The classes that turn OwnMessage into a bubble: the 16px radius with the corner next to you
 * (bottom right) at 8, padding 12 by 16. Its row (BubbleRow) keeps it to 70% of the column.
 */
export const ownBubbleClass = cn(
  "max-w-full rounded-ds-lg rounded-br-ds-sm px-ds-4 py-ds-3",
  bubbleText,
);
