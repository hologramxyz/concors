import { primitive } from "@/design-system/tokens";
import { duration, reducedMotion } from "@/lib/motion";

/**
 * The launcher and what it opens are one surface at a time: the Bots panel and a floating chat grow
 * out of the launcher and shrink back into it. All of them sit on the same bottom-right corner, so
 * the morph is a clip of the surface down to a box of the launcher's (or the panel's) size in that
 * corner, rounded as that box is, while the content fades in over the last two thirds (or out with
 * the whole closing). It does not move anything else on the page. Reduced motion is a plain fade.
 */
export interface Box {
  width: number;
  height: number;
  radius: number;
}

export function boxOf(element: Element): Box {
  const { width, height } = element.getBoundingClientRect();
  return { width, height, radius: parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0 };
}

// At rest the clip reaches this far past the surface, so it never cuts the surface's shadow.
const spill = 48;

/** The surface clipped to `box` in its bottom-right corner. */
export function cornerClip(surface: { width: number; height: number }, box: Box) {
  const top = Math.max(0, surface.height - box.height);
  const left = Math.max(0, surface.width - box.width);
  return `inset(${top}px 0px 0px ${left}px round ${box.radius}px)`;
}

/** The whole surface, and its shadow. */
export function openClip(radius: number) {
  return `inset(-${spill}px round ${radius + spill}px)`;
}

const { easing } = primitive.motion;
const running = new WeakMap<HTMLElement, Animation[]>();

// Reversing halfway carries on from where it is: a new morph starts from the clip and the fade a
// running one has reached.
function takeOver(element: HTMLElement) {
  const animations = running.get(element) ?? [];
  const moving = animations.some((animation) => animation.playState === "running");
  const opacity = (node: Element | null) =>
    moving && node ? Number(getComputedStyle(node).opacity) : 1;
  const clip = moving ? getComputedStyle(element).clipPath : "none";
  const from = {
    clip: clip === "none" ? undefined : clip,
    content: opacity(element.firstElementChild),
    whole: opacity(element),
  };
  for (const animation of animations) animation.cancel();
  running.delete(element);
  return from;
}

/**
 * Grows `element` out of `from` (the launcher's or the panel's box). Without one, as when a chat
 * comes back from its full page, it rises into place as panes do.
 */
export function grow(element: HTMLElement, from: Box | null) {
  if (!element.animate) return;
  const was = takeOver(element);
  const content = [...element.children];
  let animations: Animation[];
  if (reducedMotion()) {
    animations = [
      element.animate({ opacity: [0, 1] }, { duration: duration("fast"), easing: easing.out }),
    ];
  } else if (!from && !was.clip) {
    animations = [
      element.animate(
        { opacity: [0, 1], transform: ["translateY(8px)", "none"] },
        { duration: duration("base"), easing: easing.out },
      ),
    ];
  } else {
    const time = duration("base");
    const { width, height } = element.getBoundingClientRect();
    const start = was.clip ?? cornerClip({ width, height }, from as Box);
    const opacity = was.clip ? was.content : 0;
    animations = [
      element.animate(
        { clipPath: [start, openClip(boxOf(element).radius)] },
        { duration: time, easing: easing.move },
      ),
      ...content.map((child) =>
        child.animate(
          [
            { opacity, offset: 0 },
            { opacity, offset: opacity ? 0 : 1 / 3 },
            { opacity: 1, offset: 1 },
          ],
          { duration: time, easing: easing.out },
        ),
      ),
    ];
  }
  running.set(element, animations);
}

/**
 * Shrinks `element` into `to` (the launcher's box, in the same corner, or its own box to only fade
 * its content, as the panel does under the chat it turns into) and calls `done` at once,
 * which hides it. What shrinks is an inert copy left in its place inside `layer`, so the chat is
 * already put away while it moves: a reply arriving then stays unread.
 */
export function shrink(
  element: HTMLElement,
  layer: HTMLElement,
  to: Box,
  done: () => void,
): Promise<void> {
  if (!element.animate) {
    done();
    return Promise.resolve();
  }
  const was = takeOver(element);
  const rect = element.getBoundingClientRect();
  const origin = layer.getBoundingClientRect();
  const radius = boxOf(element).radius;
  const ghost = element.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.setAttribute("aria-hidden", "true");
  // Nothing in it may stand for the real thing: no ids, labels-by-placeholder or form names (a
  // copied checked radio would uncheck the real one).
  for (const node of [ghost, ...ghost.querySelectorAll("[id], [placeholder], [name]")]) {
    node.removeAttribute("id");
    node.removeAttribute("placeholder");
    node.removeAttribute("name");
  }
  Object.assign(ghost.style, {
    // From the layer's bottom-right corner, where the dock is anchored: its top moves as it
    // shrinks once the surface has gone.
    position: "absolute",
    right: `${origin.right - rect.right}px`,
    bottom: `${origin.bottom - rect.bottom}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    // Its own size, whatever the layer has shrunk to.
    maxWidth: "none",
    maxHeight: "none",
    margin: "0",
    pointerEvents: "none",
    // Over whatever takes its place, such as the chat the panel turns into.
    zIndex: "1",
  });
  layer.append(ghost);
  // A copy does not keep where it was scrolled to, what was typed or what a canvas (a bot's face)
  // drew: carry them over.
  const copies = ghost.querySelectorAll<HTMLElement>("*");
  element.querySelectorAll<HTMLElement>("*").forEach((node, index) => {
    const copy = copies[index];
    if (!copy) return;
    if (node.scrollTop || node.scrollLeft) copy.scrollTo(node.scrollLeft, node.scrollTop);
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement)
      (copy as HTMLTextAreaElement | HTMLInputElement).value = node.value;
    if (node instanceof HTMLCanvasElement && node.width && node.height)
      (copy as HTMLCanvasElement).getContext("2d")?.drawImage(node, 0, 0);
  });
  done();
  let animation: Animation;
  if (reducedMotion()) {
    animation = ghost.animate(
      { opacity: [was.whole, 0] },
      { duration: duration("fast", true), easing: easing.in, fill: "forwards" },
    );
  } else {
    const options = {
      duration: duration("base", true),
      easing: easing.in,
      fill: "forwards" as const,
    };
    animation = ghost.animate(
      { clipPath: [was.clip ?? openClip(radius), cornerClip(rect, to)] },
      options,
    );
    for (const child of ghost.children) child.animate({ opacity: [was.content, 0] }, options);
  }
  return new Promise<void>((resolve) => {
    animation.onfinish = () => {
      ghost.remove();
      resolve();
    };
  });
}

/** The launcher comes back as the surface reaches it. */
export function arrive(element: HTMLElement) {
  element.animate?.({ opacity: [0, 1] }, { duration: duration("fast"), easing: easing.out });
}
