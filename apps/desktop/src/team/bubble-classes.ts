import { cn } from "cn";

/** The bubble column's offset from the row's edge: the 24px avatar and the 8 beside it. */
export const AVATAR_COLUMN = "pl-ds-8";

/**
 * The height of a reply bubble holding one line: a reply's 24px line (.chat-markdown) and the 12
 * above and below it, 48. A working row is this tall, so the avatar, set at the foot of the row, is
 * already where the reply's will be when it takes the place. Its dots and words sit at the foot too
 * (`items-end`), in a line as tall as the avatar (24), so the three share one centre.
 */
export const ONE_LINE_BUBBLE = "h-ds-12";

/** The 14px body of a bubble (team/bot-bubbles.tsx), its code blocks at the bubble's full width. */
export const bubbleText =
  "text-[length:var(--ds-font-size-14)] leading-(--ds-font-leading-14) break-words";

/**
 * A bubble toolbar's actions. Quiet: the secondary icon colour, primary on hover, keyboard focus or
 * an open menu. 24px icon buttons, also on a phone (mobile.css widens their hit area).
 */
export const bubbleActions =
  "contents [&_.mobile-copy-button]:size-(--ds-size-control-sm) [&_.mobile-copy-button_svg]:size-ds-icon-sm [&_button]:text-fg-secondary [&_button:focus-visible]:text-fg-primary [&_button:hover]:text-fg-primary [&_button[aria-expanded=true]]:text-fg-primary";

/**
 * The classes that turn OwnMessage into a bubble: the 16px radius with the corner next to you
 * (bottom right) at 8, padding 12 by 16. Its row (BubbleRow) keeps it to 70% of the column.
 */
export const ownBubbleClass = cn(
  "max-w-full rounded-ds-lg rounded-br-ds-sm px-ds-4 py-ds-3",
  bubbleText,
);
