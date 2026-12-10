import { useLayoutEffect, useRef, type RefObject } from "react";

/** How long a card takes to fade in or slide to its new place. */
export const CARD_MOTION_MS = 200;

/** Where a card sits in its scrolling column, so scrolling never reads as the card moving. */
function placeOf(card: HTMLElement) {
  const rect = card.getBoundingClientRect();
  const scroller = card.closest<HTMLElement>("[data-motion-scroll]");
  const frame = scroller?.getBoundingClientRect();
  return {
    left: rect.left - (frame?.left ?? 0) + (scroller?.scrollLeft ?? 0),
    top: rect.top - (frame?.top ?? 0) + (scroller?.scrollTop ?? 0),
  };
}

/**
 * Overview's cards and rows as chats move between groups: one that arrives in a group (a chat that
 * changed column, or a new one) fades in where it lands, and the others slide from where they
 * were to where they are now, so the cards under one that left close its gap. Cards are found by
 * `data-motion-id` (the chat) and `data-motion-group` (its group) under `root`. Nothing moves the
 * first time it draws, or under Reduce Motion.
 */
export function useCardMotion(root: RefObject<HTMLElement | null>) {
  const last = useRef<Map<string, { group: string; left: number; top: number }> | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const before = last.current;
    const now = new Map<string, { group: string; left: number; top: number }>();
    for (const card of element.querySelectorAll<HTMLElement>("[data-motion-id]")) {
      const id = card.dataset["motionId"] ?? "";
      const group = card.dataset["motionGroup"] ?? "";
      const place = placeOf(card);
      now.set(id, { group, ...place });
      const was = before?.get(id);
      if (!before || still || typeof card.animate !== "function") continue;
      if (!was || was.group !== group) {
        card.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: CARD_MOTION_MS,
          easing: "ease-out",
        });
        continue;
      }
      const dx = was.left - place.left;
      const dy = was.top - place.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)
        card.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
          { duration: CARD_MOTION_MS, easing: "cubic-bezier(0.2, 0, 0, 1)" },
        );
    }
    last.current = now;
  });
}
