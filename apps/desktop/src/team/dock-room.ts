import { useCallback } from "react";
import { duration, reducedMotion } from "@/lib/motion";
import { layout, primitive } from "@/design-system/tokens";

/**
 * The room a page's own conversation gives what floats over its right side: the bot dock's open
 * chats and its Bots list. A column (a conversation's messages and composer) says it is there; the
 * dock says how much of the pane it takes from the right; each column moves left by what it needs
 * to, through `--bot-dock-clear` (styles.css: .dock-aware-composer, .dock-aware-log). A bot's own
 * full chat is not a column: nothing floats beside it.
 */
const columns = new Set<HTMLElement>();
const listeners = new Set<() => void>();
/** What the dock takes, from the pane's right edge at `right` on the page; 0 with nothing open. */
let taken = { right: 0, clear: 0 };
const moving = new WeakMap<HTMLElement, Animation>();

const property = "--bot-dock-clear";
const gap = parseFloat(primitive.space[3]);
const margin = parseFloat(primitive.space[4]);
const gutter = parseFloat(primitive.space[6]);
const reading = parseFloat(layout.reading);
/** The narrowest a page's composer is made for a row of chats: its controls on one line. */
export const composerMin = 320;
/** Under this a composer cannot show its send button: the column is under the dock, not beside it. */
const composerLeast = 80;

/**
 * How far from the pane's left edge the row of floating chats may reach, for a page whose columns
 * are at `boxes` (from the pane's left edge): the composer beside the row keeps its minimum. A row
 * without room for a chat then takes some of the composer's (`rowLeast` is the row's own minimum,
 * `rowEnd` where it ends). A column with no room for both is passed over for the one before it.
 */
export function rowStart(
  boxes: { left: number; right: number }[],
  rowEnd: number,
  rowLeast: number,
) {
  for (const { left } of [...boxes].sort((a, b) => b.right - a.right)) {
    const edge = left + gutter + gap;
    const start = Math.min(edge + composerMin, rowEnd - rowLeast);
    if (start >= edge + composerLeast) return start;
  }
  return margin;
}

/**
 * How much of its own right side a column this wide keeps clear, `inset` from the pane's right edge
 * (beside a side panel or a split), of the `clear` the dock takes. 0 where there is no room to: the
 * composer would be too narrow to use.
 */
export function columnClear(clear: number, inset: number, width: number) {
  const own = clear - Math.max(0, inset);
  return own > gutter && width - own - gutter >= composerLeast ? own : 0;
}

/**
 * How far the composer's right edge is from its column's with nothing open, in a column this wide
 * with this gutter: as .dock-aware-composer has it, centred at reading width or clear of the
 * launcher (`launcher`, 0 where a panel stands between them).
 */
export function restRight(width: number, gutter: number, launcher: number) {
  return Math.max(gutter + (width - 2 * gutter - reading) / 2, launcher, gutter);
}

/** `restRight` for a column on the page. Worked out rather than measured: putting it back to
    measure it would wrap the messages again, and move them, for a frame. */
function restOf(column: HTMLElement, width: number) {
  const composer = [...column.querySelectorAll(".dock-aware-composer")].at(-1);
  if (!composer) return 0;
  const now = getComputedStyle(composer);
  // Lengths added together (App.tsx): a custom property is not worked out for us.
  const launcher = (now.getPropertyValue("--bot-dock-gutter").match(/[\d.]+(?=px)/g) ?? [])
    .map(Number)
    .reduce((sum, length) => sum + length, 0);
  const own = parseFloat(now.getPropertyValue("--ds-layout-gutter")) || gutter;
  return restRight(width, own, launcher);
}

function apply(column: HTMLElement, move: boolean) {
  const box = column.getBoundingClientRect();
  if (!box.width) return;
  const to = taken.clear ? columnClear(taken.clear, taken.right - box.right, box.width) : 0;
  const set = parseFloat(column.style.getPropertyValue(property)) || 0;
  const running = moving.get(column);
  if (move && to === set) return;
  // From wherever it had got to, if what is open changed on the way.
  const at = running ? parseFloat(getComputedStyle(column).getPropertyValue(property)) || 0 : set;
  running?.cancel();
  moving.delete(column);
  const change = (value: number) =>
    value
      ? column.style.setProperty(property, `${value}px`)
      : column.style.removeProperty(property);
  if (!move || reducedMotion()) return change(to);
  // Between where the composer is seen to be: a wide pane's centred column has some room already.
  const rest = restOf(column, box.width);
  change(to);
  const [from, end] = [Math.max(at, rest), Math.max(to, rest)];
  if (from === end) return;
  const animation = column.animate(
    { [property]: [`${from}px`, `${end}px`] },
    { duration: duration("slow"), easing: primitive.motion.easing.move },
  );
  moving.set(column, animation);
  animation.onfinish = () => {
    if (moving.get(column) === animation) moving.delete(column);
  };
}

/** The dock's side: what it takes of its pane. `move` when a chat or the list opened or closed. */
export function takeRoom(right: number, clear: number, move: boolean) {
  if (taken.right === right && taken.clear === clear) return;
  taken = { right, clear };
  for (const column of columns) apply(column, move);
}

/** The columns in a pane, from its left edge, for `rowStart`. */
export function columnsIn(pane: Element) {
  const left = pane.getBoundingClientRect().left;
  return [...columns].flatMap((column) => {
    const box = column.getBoundingClientRect();
    return box.width && pane.contains(column)
      ? [{ left: box.left - left, right: box.right - left }]
      : [];
  });
}

/** Told when a column comes, goes or changes size. */
export function watchColumns(changed: () => void) {
  listeners.add(changed);
  return () => {
    listeners.delete(changed);
  };
}

/**
 * The page's side: a ref for the element holding a conversation and its composer. `within` takes
 * the parent of the element it is put on, where that is someone else's to render.
 */
export function useDockRoom(on: boolean, within = false) {
  return useCallback(
    (element: HTMLElement | null) => {
      const column = within ? element?.parentElement : element;
      if (!column || !on) return;
      const tell = () => {
        for (const listener of listeners) listener();
      };
      let box = "";
      const measure = () => {
        const { left, right } = column.getBoundingClientRect();
        if (box === `${left} ${right}`) return;
        box = `${left} ${right}`;
        apply(column, false);
        tell();
      };
      columns.add(column);
      measure();
      const resized = new ResizeObserver(measure);
      resized.observe(column);
      return () => {
        resized.disconnect();
        columns.delete(column);
        moving.get(column)?.cancel();
        column.style.removeProperty(property);
        tell();
      };
    },
    [on, within],
  );
}
