import { useLayoutEffect, useRef, type RefObject } from "react";
import { duration, reducedMotion } from "@/lib/motion";

/**
 * A streaming reply's bubble grows to its new size instead of jumping to it each time more text
 * arrives (docs/design-system/motion.md, rule 1): its width while the words fill the first line,
 * then its height, a line at a time. The words inside are laid out at the bubble's new size at once
 * and the bubble's edge catches up over them, so nothing wraps again while it moves. A change that
 * arrives mid-move carries on from where the edge is. The curve is `out`, not `move`: a stream
 * retargets every few frames, and a curve that starts slowly would stall at each one.
 *
 * `from`, on the first run, is what the bubble grows out of: the working status it replaces. With
 * none, a bubble starts at its own size. Reduced motion sizes it at once.
 *
 * Between moves the bubble keeps no size of its own, so it follows the column like any other.
 */
export function useBubbleGrow(change: unknown, from?: RefObject<HTMLElement | null>) {
  /** The bubble, whose size moves. */
  const bubble = useRef<HTMLDivElement>(null);
  /** What is in it, laid out at the new size at once. */
  const content = useRef<HTMLDivElement>(null);
  /**
   * The size it was drawn at. By the time a change is seen the new words are already laid out, so
   * the size to grow from is the one remembered from before: from the last change, or from the
   * column resizing it in between.
   */
  const drawn = useRef<{ width: number; height: number } | null>(null);
  const moving = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      if (!moving.current) drawn.current = element.getBoundingClientRect();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer.current);
    };
  }, []);
  useLayoutEffect(() => {
    const element = bubble.current;
    const inner = content.current;
    if (!element || !inner) return;
    // Mid-move, the edge is where the held size has got to; otherwise where it was last drawn, or
    // on its first change what it grows out of.
    const start = moving.current
      ? element.getBoundingClientRect()
      : (drawn.current ?? from?.current?.getBoundingClientRect());
    const settle = () => {
      moving.current = false;
      element.style.transition = "";
      element.style.width = "";
      element.style.height = "";
      element.style.overflow = "";
      inner.style.width = "";
      drawn.current = element.getBoundingClientRect();
    };
    window.clearTimeout(timer.current);
    // Its natural size, with nothing held.
    element.style.transition = "none";
    element.style.width = "";
    element.style.height = "";
    inner.style.width = "";
    const end = element.getBoundingClientRect();
    if (
      !start ||
      reducedMotion() ||
      (Math.abs(end.width - start.width) < 0.5 && Math.abs(end.height - start.height) < 0.5)
    ) {
      settle();
      return;
    }
    moving.current = true;
    inner.style.width = `${inner.getBoundingClientRect().width}px`;
    element.style.overflow = "clip";
    element.style.width = `${start.width}px`;
    element.style.height = `${start.height}px`;
    // The held size is laid out before the transition to the new one starts.
    void element.offsetWidth;
    const length = "var(--ds-motion-duration-base) var(--ds-motion-easing-out)";
    element.style.transition = `width ${length}, height ${length}`;
    element.style.width = `${end.width}px`;
    element.style.height = `${end.height}px`;
    timer.current = window.setTimeout(settle, duration("base") + 50);
  }, [change, from]);
  return { bubble, content };
}
