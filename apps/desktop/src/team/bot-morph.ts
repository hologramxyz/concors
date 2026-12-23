import { primitive } from "@/design-system/tokens";
import { duration, reducedMotion } from "@/lib/motion";

/**
 * The launcher and what it opens are one surface: the Bots panel and a floating chat open out of
 * the launcher's shape and close back into it, and the panel turns into a chat by resizing. What
 * moves is a shell (the surface without its content) whose width, height and corners go from one
 * shape to the other, on the bottom-right corner they all share. Content fades in once the shell is
 * open and out before it closes. Nothing else on the page moves. Reduced motion is a plain fade.
 */
export interface Box {
  width: number;
  height: number;
  radius: number;
  /** Its bottom-right corner on the page, for a surface moved elsewhere to travel from or to. */
  right?: number;
  bottom?: number;
}

export function boxOf(element: Element): Box {
  const { width, height, right, bottom } = element.getBoundingClientRect();
  // A pill's radius is a token far larger than it is; its corners are half its height.
  const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
  return { width, height, radius: Math.min(radius, width / 2, height / 2), right, bottom };
}

/**
 * How far `element`'s bottom-right corner is from `corner`'s: a surface the person moved
 * (`data-placed`) travels that far as it opens out of, or closes into, a shape somewhere else.
 * Surfaces in their own corner share it with the launcher's column, and only change shape.
 */
function travel(
  element: Element,
  corner: { right?: number; bottom?: number } | DOMRect,
  placed = element.hasAttribute("data-placed"),
) {
  if (!placed || corner.right === undefined) return undefined;
  const rect = element.getBoundingClientRect();
  const x = corner.right - rect.right;
  const y = (corner.bottom ?? rect.bottom) - rect.bottom;
  return Math.abs(x) < 0.5 && Math.abs(y) < 0.5 ? undefined : `translate(${x}px, ${y}px)`;
}

const { easing } = primitive.motion;

/** A surface's own corners, which may differ top and bottom. */
const cornersOf = (element: Element) => getComputedStyle(element).borderRadius;

const shapeOf = (box: Box) => ({
  width: `${box.width}px`,
  height: `${box.height}px`,
  borderRadius: `${box.radius}px`,
});

// The shell of a surface on screen: while it moves, the surface itself is hidden. A morph that
// starts on a surface whose shell is still moving carries on from where that shell has got to.
const shells = new WeakMap<HTMLElement, { shell: HTMLElement; animations: Animation[] }>();

function takeOver(element: HTMLElement) {
  const running = shells.get(element);
  shells.delete(element);
  if (!running) return undefined;
  const { shell, animations } = running;
  const now = getComputedStyle(shell);
  // Where it had got to on the way, too, for a surface travelling from or to another corner.
  const from = {
    width: now.width,
    height: now.height,
    borderRadius: now.borderRadius,
    transform: now.transform === "none" ? "" : now.transform,
  };
  for (const animation of animations) animation.cancel();
  for (const animation of element.getAnimations({ subtree: true })) animation.cancel();
  Object.assign(shell.style, from);
  return shell;
}

/** Pinned to `layer` at `element`'s bottom-right corner, where every surface here is anchored. */
function pin(shell: HTMLElement, element: Element, layer: HTMLElement) {
  const rect = element.getBoundingClientRect();
  const origin = layer.getBoundingClientRect();
  Object.assign(shell.style, {
    position: "absolute",
    // A surface the person moved is placed by its top-left corner; the shell by its bottom-right.
    left: "auto",
    top: "auto",
    right: `${origin.right - rect.right}px`,
    bottom: `${origin.bottom - rect.bottom}px`,
    // Its own size, whatever the layer allows.
    maxWidth: "none",
    maxHeight: "none",
    minWidth: "0",
    minHeight: "0",
    margin: "0",
    overflow: "hidden",
    pointerEvents: "none",
    // Over whatever takes its place.
    zIndex: "1",
  });
}

/** A copy of `element` that stands for nothing: no ids, labels-by-placeholder or form names. */
function copyOf(element: HTMLElement, deep: boolean) {
  const copy = element.cloneNode(deep) as HTMLElement;
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  for (const node of [copy, ...copy.querySelectorAll("[id], [placeholder], [name]")]) {
    node.removeAttribute("id");
    node.removeAttribute("placeholder");
    node.removeAttribute("name");
    node.removeAttribute("role");
    node.removeAttribute("aria-label");
  }
  copy.removeAttribute("tabindex");
  return copy;
}

/**
 * Leaves an inert copy of `element` in its place in `layer`, its content fading out, for the
 * caller to hide the real one at once (a reply arriving then stays unread). The copy is the shell
 * that the next surface grows out of (`grow`) or that shrinks into the launcher (`shrink`).
 */
export function leave(element: HTMLElement, layer: HTMLElement): HTMLElement {
  const moving = takeOver(element);
  if (moving) return moving;
  const rect = element.getBoundingClientRect();
  const shell = copyOf(element, true);
  pin(shell, element, layer);
  Object.assign(shell.style, { width: `${rect.width}px`, height: `${rect.height}px` });
  layer.append(shell);
  // A copy does not keep where it was scrolled to, what was typed or what a canvas (a bot's face)
  // drew: carry them over.
  const copies = shell.querySelectorAll<HTMLElement>("*");
  element.querySelectorAll<HTMLElement>("*").forEach((node, index) => {
    const copy = copies[index];
    if (!copy) return;
    // A new element would play its entrance (a bubble sliding in) again.
    copy.style.animation = "none";
    if (node.scrollTop || node.scrollLeft) copy.scrollTo(node.scrollLeft, node.scrollTop);
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement)
      (copy as HTMLTextAreaElement | HTMLInputElement).value = node.value;
    if (node instanceof HTMLCanvasElement && node.width && node.height)
      (copy as HTMLCanvasElement).getContext("2d")?.drawImage(node, 0, 0);
  });
  if (!shell.animate) return shell;
  if (reducedMotion()) {
    shell.animate(
      { opacity: [1, 0] },
      { duration: duration("quick", true), easing: easing.in, fill: "forwards" },
    );
  } else {
    // From wherever each part had got to: a chat put away while still fading in.
    const from = [...element.children].map((child) => Number(getComputedStyle(child).opacity));
    [...shell.children].forEach((child, index) =>
      child.animate(
        { opacity: [from[index] ?? 1, 0] },
        { duration: duration("fast", true), easing: easing.in, fill: "forwards" },
      ),
    );
  }
  return shell;
}

/**
 * How long until `shell`'s content has gone: the shape waits that long before it moves. None for
 * a shell that has no content left (the launcher's, or one caught halfway).
 */
function fading(shell: HTMLElement) {
  let left = 0;
  for (const child of shell.children)
    for (const animation of child.getAnimations()) {
      const end = Number(animation.effect?.getComputedTiming().endTime ?? 0);
      left = Math.max(left, end - Number(animation.currentTime ?? 0));
    }
  return left;
}

/** Takes `shell` away: the opening it stood for went nowhere. */
export function dissolve(shell: HTMLElement) {
  if (!shell.animate) return shell.remove();
  shell.animate(
    { opacity: [Number(getComputedStyle(shell).opacity), 0] },
    { duration: duration("quick", true), easing: easing.in, fill: "forwards" },
  ).onfinish = () => shell.remove();
}

/**
 * Opens `element` out of `from`: the launcher's shape (a box) or the shell another surface left
 * (`leave`), which then resizes into this one. Without either, as when a chat comes back from its
 * full page, it rises into place as panes do.
 */
export function grow(element: HTMLElement, layer: HTMLElement, from: Box | HTMLElement | null) {
  if (!element.animate) return from instanceof HTMLElement ? from.remove() : undefined;
  const moving = takeOver(element);
  const source = moving ?? from;
  if (reducedMotion()) {
    if (source instanceof HTMLElement) dissolve(source);
    element.animate({ opacity: [0, 1] }, { duration: duration("quick"), easing: easing.out });
    return;
  }
  if (!source) {
    element.animate(
      { opacity: [0, 1], transform: ["translateY(8px)", "none"] },
      { duration: duration("base"), easing: easing.out },
    );
    return;
  }
  let shell: HTMLElement;
  let start: Keyframe;
  // Where the shape starts, before its shell is pinned at this surface's corner.
  const away =
    source instanceof HTMLElement
      ? travel(
          element,
          source.getBoundingClientRect(),
          element.hasAttribute("data-placed") || source.hasAttribute("data-placed"),
        )
      : travel(element, source);
  // A shell another surface left starts to move once that surface's content has gone.
  const wait = source instanceof HTMLElement ? fading(source) : 0;
  if (source instanceof HTMLElement) {
    shell = source;
    const now = getComputedStyle(shell);
    start = { width: now.width, height: now.height, borderRadius: now.borderRadius };
  } else {
    // The surface's own shell, without its content, in the launcher's shape.
    shell = copyOf(element, false);
    shell.removeAttribute("style");
    start = shapeOf(source);
    Object.assign(shell.style, start);
  }
  // The travel (if any) is in the keyframes, from wherever the shell was on screen.
  shell.style.transform = "";
  // Out of the layer's flow before it joins it, or it would push the surface it measures aside.
  pin(shell, element, layer);
  if (!shell.isConnected) layer.append(shell);
  const { width, height } = element.getBoundingClientRect();
  const time = duration("base");
  const animations = [
    shell.animate(
      [
        { ...start, ...(away && { transform: away }) },
        {
          width: `${width}px`,
          height: `${height}px`,
          borderRadius: cornersOf(element),
          ...(away && { transform: "none" }),
        },
      ],
      { duration: time, delay: wait, easing: easing.move, fill: "both" },
    ),
    // The surface waits under its shell, then its content fades in once the shell is open.
    element.animate({ opacity: [0, 0] }, { duration: wait + time }),
    ...[...element.children].map((child) =>
      child.animate(
        { opacity: [0, 1] },
        { duration: duration("fast"), delay: wait + time, easing: easing.out, fill: "backwards" },
      ),
    ),
  ];
  const [resize] = animations;
  if (resize)
    resize.onfinish = () => {
      shell.remove();
      if (shells.get(element)?.shell === shell) shells.delete(element);
    };
  shells.set(element, { shell, animations });
}

/**
 * Closes `element` into `to` (the launcher's shape) and calls `done` at once, which hides it: its
 * content fades out first, then its shell shrinks into the launcher.
 */
export function shrink(
  element: HTMLElement,
  layer: HTMLElement,
  to: Box,
  done: () => void,
): Promise<void> {
  const away = travel(element, to);
  const shell = leave(element, layer);
  done();
  if (!shell.animate) {
    shell.remove();
    return Promise.resolve();
  }
  if (reducedMotion()) {
    return new Promise<void>((resolve) => {
      const last = shell.getAnimations().at(-1);
      if (!last) {
        shell.remove();
        return resolve();
      }
      last.onfinish = () => {
        shell.remove();
        resolve();
      };
    });
  }
  const now = getComputedStyle(shell);
  // The content goes first, then the shape.
  const animation = shell.animate(
    [
      {
        width: now.width,
        height: now.height,
        borderRadius: now.borderRadius,
        ...(away && { transform: now.transform }),
      },
      { ...shapeOf(to), ...(away && { transform: away }) },
    ],
    {
      duration: duration("base", true),
      delay: fading(shell),
      easing: easing.in,
      fill: "both",
    },
  );
  return new Promise<void>((resolve) => {
    animation.onfinish = () => {
      shell.remove();
      resolve();
    };
  });
}

/** The launcher comes back as the surface reaches it. */
export function arrive(element: HTMLElement) {
  element.animate?.({ opacity: [0, 1] }, { duration: duration("fast"), easing: easing.out });
}
