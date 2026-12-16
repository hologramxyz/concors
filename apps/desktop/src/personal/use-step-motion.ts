import { useLayoutEffect, type RefObject } from "react";
import { duration, move, reducedMotion } from "@/lib/motion";

/** What the popup showed before this item: a picture of it, and how tall the popup was. */
export interface LastStep {
  picture: HTMLElement;
  height: number;
}

/**
 * Stepping between the popup's items moves it as one: its height goes from the last item's to this
 * one's, with its top held, while a picture of the last item fades out under this one fading in.
 * For the element that holds one item, new for each; `lastRef` outlives it, and starts empty, so the
 * item the popup opens on does not move.
 */
export function useStepMotion(
  step: RefObject<HTMLElement | null>,
  lastRef: RefObject<LastStep | null>,
) {
  useLayoutEffect(() => {
    const item = step.current;
    const card = item?.closest<HTMLElement>("[data-needs-you-popup]");
    if (!item || !card) return;
    const from = lastRef.current;
    lastRef.current = null;
    let stop: (() => void) | undefined;
    if (from && !reducedMotion()) {
      const to = card.offsetHeight;
      const { picture } = from;
      Object.assign(picture.style, {
        // It is a picture: it does not arrive again.
        animation: "none",
        transition: "none",
        position: "absolute",
        top: `${item.offsetTop}px`,
        left: `${item.offsetLeft}px`,
        width: `${item.offsetWidth}px`,
      });
      picture.setAttribute("inert", "");
      picture.setAttribute("aria-hidden", "true");
      card.append(picture);
      card.style.overflow = "hidden";
      const still = () => {
        card.style.height = "";
        card.style.overflow = "";
      };
      const stopHeight = move(
        duration("base"),
        (progress) => (card.style.height = `${from.height + (to - from.height) * progress}px`),
        still,
      );
      const stopFade = move(
        duration("quick"),
        (_, time) => (picture.style.opacity = String(1 - time)),
        () => picture.remove(),
      );
      stop = () => {
        stopHeight();
        stopFade();
        picture.remove();
        still();
      };
    }
    return () => {
      // On its way out, while it still has its size and place.
      lastRef.current = { picture: item.cloneNode(true) as HTMLElement, height: card.offsetHeight };
      stop?.();
    };
  }, [step, lastRef]);
}
