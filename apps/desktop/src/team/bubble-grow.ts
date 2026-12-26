import { useLayoutEffect, useRef, type RefObject } from "react";
import { duration, move, outCurve } from "@/lib/motion";

/**
 * A streaming reply's bubble grows downward to fit its words instead of jumping a line at a time
 * (docs/design-system/motion.md, rule 1). Only its height moves. Its width is always its natural
 * one, as wide as its text up to the column's limit, so the words are laid out once at the size they
 * keep: the first line widens with its words, and from the first wrapped line on the bubble is at
 * its full width. A bubble whose width eased would hold its words in a narrower box than theirs, and
 * they would wrap into a thin column, then wrap again as the edge caught up.
 *
 * The height steps on whole pixels, so what sits at the row's foot (the avatar, beside the last
 * line) never lands between two. A change that arrives mid-move carries on from where the edge is.
 * The curve is `out`, not `move`: a stream retargets every few frames, and a curve that starts
 * slowly would stall at each one.
 *
 * `from`, on the first run, is what the bubble grows out of: the working status it replaces, which
 * is a one-line bubble tall, so a one-line reply takes its place without moving. With none, a bubble
 * starts at its own size. Reduced motion sizes it at once.
 *
 * Between moves the bubble keeps no size of its own, so it follows the column like any other.
 *
 * `id` names the reply. Its bubble is drawn in one place while its turn runs and in another once it
 * is stored, and the second carries on from the height the first was moving at (`moving`), rather
 * than being its full size at once with the log left behind.
 */
const moving = new Map<string, number>();
const KEPT = 32;

export function useBubbleGrow(change: unknown, from?: RefObject<HTMLElement | null>, id?: string) {
  /** The bubble, whose height moves. */
  const bubble = useRef<HTMLDivElement>(null);
  /** What is in it (its words, for useFreshText). */
  const content = useRef<HTMLDivElement>(null);
  /**
   * The height it was drawn at. By the time a change is seen the new words are already laid out, so
   * the height to grow from is the one remembered from before: from the last change, or from the
   * column resizing it in between.
   */
  const drawn = useRef<number | null>(null);
  /** The height held mid-move, or null when it is not moving. */
  const held = useRef<number | null>(null);
  const stop = useRef<(() => void) | undefined>(undefined);
  /** The frame after a move, in which it stops counting as growing. */
  const settled = useRef(0);
  // When the move under way last drew a frame. A move that takes over from it counts from then:
  // words written a frame at a time start a new move every frame, and on a slow device each would
  // otherwise be replaced before it had moved at all, leaving the bubble far behind its words.
  const drew = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (held.current === null) drawn.current = element.getBoundingClientRect().height;
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      stop.current?.();
      cancelAnimationFrame(settled.current);
    };
  }, []);
  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element) return;
    const carried = id === undefined ? undefined : moving.get(id);
    if (id !== undefined) moving.delete(id);
    const start =
      held.current ??
      drawn.current ??
      carried ??
      from?.current?.getBoundingClientRect().height ??
      null;
    stop.current?.();
    cancelAnimationFrame(settled.current);
    const settle = () => {
      held.current = null;
      drew.current = null;
      if (id !== undefined) moving.delete(id);
      // A frame later, so the log follows the last step exactly too. That step is as large as the
      // frame was long, and after a slow one the log would glide after an edge already in place.
      settled.current = requestAnimationFrame(() => delete element.dataset["growing"]);
      element.style.height = "";
      element.style.overflow = "";
      drawn.current = element.getBoundingClientRect().height;
    };
    // Its natural height, with nothing held.
    element.style.height = "";
    const end = Math.round(element.getBoundingClientRect().height);
    if (start === null || Math.abs(end - start) < 0.5) {
      settle();
      return;
    }
    element.style.overflow = "clip";
    // While it grows, the log follows its edge exactly rather than gliding (glide-end.ts).
    element.dataset["growing"] = "";
    stop.current = move(
      duration("base"),
      (progress, time) => {
        if (time > 0 || drew.current === null) drew.current = performance.now();
        const height = Math.round(start + (end - start) * progress);
        held.current = height;
        element.style.height = `${height}px`;
        if (id !== undefined) {
          moving.set(id, height);
          if (moving.size > KEPT) for (const oldest of moving.keys()) return moving.delete(oldest);
        }
      },
      settle,
      outCurve,
      drew.current ?? undefined,
    );
  }, [change, from, id]);
  return { bubble, content };
}
