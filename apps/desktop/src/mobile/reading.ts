import { useEffect } from "react";

/**
 * Whether the tab strip is put away while a chat is being read. On an unfolded phone held upright
 * the strip is a second row over the chat; scrolling down the chat slides it away and scrolling
 * back up returns it, as a browser does with its toolbar. It decides nothing about the keyboard,
 * which puts the strip away by its own rule.
 */

/** A finger resting on the screen drifts less than this; past it, it is reading on or going back. */
const TRAVEL = 12;
/** A fling keeps scrolling this long after the finger lifts. */
const COAST_MS = 1500;
/** The strip's slide resizes the pane, which moves its scroll; that is not the person. */
const SLIDE_MS = 400;
/** The strip's row and its gap: a chat with less than this to scroll would stop scrolling without it. */
const STRIP_ROOM = 64;

export interface Reading {
  away: boolean;
  travel: number;
}

/**
 * The strip's state after the person scrolls by `delta` (down is positive) and ends `top` from the
 * start. Travel adds up in one direction and starts over on a turn, so a wobble never flips it;
 * the top of the chat always shows the strip.
 */
export function readingAfter(state: Reading, delta: number, top: number): Reading {
  if (top <= 0) return { away: false, travel: 0 };
  const travel = Math.sign(delta) === Math.sign(state.travel) ? state.travel + delta : delta;
  if (travel >= TRAVEL) return { away: true, travel: 0 };
  if (travel <= -TRAVEL) return { away: false, travel: 0 };
  return { away: state.away, travel };
}

/**
 * Marks the root `data-tabs-away` while the person reads down a pane under `root`, when `enabled`.
 * Only scrolls that follow a touch or the wheel count: a chat that scrolls itself as an answer
 * arrives leaves the strip where it is. `reset` changing (another tab) brings the strip back.
 */
export function useTabsAwayWhileReading(
  root: HTMLElement | null,
  enabled: boolean,
  reset: unknown,
) {
  useEffect(() => {
    if (!root || !enabled) return;
    const html = document.documentElement;
    let state: Reading = { away: false, travel: 0 };
    let handUntil = 0;
    let quietUntil = 0;
    const tops = new WeakMap<EventTarget, number>();
    const hand = () => (handUntil = performance.now() + COAST_MS);
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const before = tops.get(target);
      tops.set(target, target.scrollTop);
      const now = performance.now();
      // Arriving at the top always shows the strip, however the chat got there; a table scrolled
      // sideways has not moved down its length.
      if (state.away && before !== undefined && before > 0 && target.scrollTop <= 0) {
        state = { away: false, travel: 0 };
        html.removeAttribute("data-tabs-away");
        quietUntil = now + SLIDE_MS;
        return;
      }
      // Only an unfolded phone held upright has the strip as a row to put away.
      if (!html.hasAttribute("data-status-corner")) return;
      if (before === undefined || now > handUntil || now < quietUntil) return;
      // Only a chat or a page scrolling down its length; a row scrolling sideways says nothing.
      if (target.scrollHeight <= target.clientHeight) return;
      let next = readingAfter(state, target.scrollTop - before, target.scrollTop);
      // Putting the strip away must leave the chat able to scroll back, or nothing returns it.
      if (!state.away && next.away && target.scrollHeight - target.clientHeight < STRIP_ROOM)
        next = { away: false, travel: 0 };
      if (next.away !== state.away) {
        html.toggleAttribute("data-tabs-away", next.away);
        quietUntil = now + SLIDE_MS;
      }
      state = next;
    };
    root.addEventListener("scroll", onScroll, { capture: true, passive: true });
    root.addEventListener("touchmove", hand, { passive: true });
    root.addEventListener("wheel", hand, { passive: true });
    return () => {
      root.removeEventListener("scroll", onScroll, { capture: true });
      root.removeEventListener("touchmove", hand);
      root.removeEventListener("wheel", hand);
      html.removeAttribute("data-tabs-away");
    };
  }, [root, enabled, reset]);
}
