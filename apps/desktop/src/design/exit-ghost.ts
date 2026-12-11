/**
 * EXPLORATION ONLY: branch explore/design-language-bold, never merged.
 *
 * Lets something that unmounts at once (the chat-deleted toast, an answered request's card) be
 * seen leaving, on the design look's exit clock, without keeping the real component mounted: when
 * it goes, a copy of how it looked is left in its place, inert and hidden from assistive tech, and
 * fades out. The real one is gone at the same moment as today, so nothing it did (its keyboard
 * listeners, its focus, its buttons) outlives it.
 *
 * Does nothing in today's look (no `data-design`), under reduced motion (the exit token is 0ms),
 * or when what held it left too (a chat switched away), where a copy fading over the next chat
 * would be noise. The real upgrade would give these components a proper exit instead.
 */
import { useCallback, useLayoutEffect, type RefObject } from "react";

/** A CSS time ("160ms", "0.16s") in milliseconds; anything else is 0. */
export function cssTimeMs(value: string): number {
  const match = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(value);
  if (!match) return 0;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return match[2] === "s" ? amount * 1000 : amount;
}

/**
 * A copy of `element` where it stands, fading out on the look's exit clock, then removed. `holder`
 * is a selector for what holds it; the copy is only left while that is still on screen. Empty, it
 * is always left (a toast, held by the page).
 */
export function leaveWithGhost(element: HTMLElement | null, holder: string) {
  const root = document.documentElement;
  if (!element?.isConnected || !root.dataset["design"]) return;
  const style = getComputedStyle(root);
  const duration = cssTimeMs(style.getPropertyValue("--dl-dur-exit"));
  if (duration <= 0) return;
  const anchor = holder ? (element.parentElement?.closest(holder) ?? null) : null;
  const rect = element.getBoundingClientRect();
  const ghost = element.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  ghost.removeAttribute("role");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.dataset["dlGhost"] = "";
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: "0",
    translate: "none",
    transform: "none",
    pointerEvents: "none",
    zIndex: "60",
  });
  // After React has removed the real one: only if what held it is still on screen.
  queueMicrotask(() => {
    if (holder && !anchor?.isConnected) return;
    document.body.append(ghost);
    const scale = style.getPropertyValue("--dl-exit-scale").trim() || "1";
    const easing = style.getPropertyValue("--dl-ease-exit").trim() || "ease";
    const leaving = ghost.animate(
      [
        { opacity: 1, transform: "none" },
        { opacity: 0, transform: `translateY(-4px) scale(${scale})` },
      ],
      { duration, easing, fill: "forwards" },
    );
    const remove = () => ghost.remove();
    leaving.onfinish = remove;
    leaving.oncancel = remove;
  });
}

/** Leaves a fading copy of `ref`'s element when this component unmounts (see above). */
export function useExitGhost(ref: RefObject<HTMLElement | null>, holder: string) {
  useLayoutEffect(() => {
    const element = ref.current;
    return () => leaveWithGhost(element, holder);
  }, [ref, holder]);
}

/** The same for an element rendered without a component of its own: a stable callback ref. */
export function useExitGhostRef(holder: string) {
  return useCallback(
    (element: HTMLElement | null) => (element ? () => leaveWithGhost(element, holder) : undefined),
    [holder],
  );
}
