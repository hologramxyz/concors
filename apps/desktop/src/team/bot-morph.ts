import { primitive } from "@/design-system/tokens";
import { duration, reducedMotion } from "@/lib/motion";

/**
 * The launcher and what it opens are one surface: the Bots panel and a floating chat open out of
 * the launcher's shape and close back into it, and the panel turns into a chat by resizing. What
 * moves is a shell (the surface without its content) whose width, height and corners go from one
 * shape to the other, on the bottom-right corner they all share. Content fades in once the shell is
 * open and out before it closes. Beside the rail the surface itself opens instead (`unveil`), its
 * content already there and fading in as it does, and the row of chats moves with it on one
 * timeline (`rowTime`). Reduced motion is a plain fade.
 */
export interface Box {
  width: number;
  height: number;
  radius: number;
}

export function boxOf(element: Element): Box {
  const { width, height } = element.getBoundingClientRect();
  // A pill's radius is a token far larger than it is; its corners are half its height.
  const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
  return { width, height, radius: Math.min(radius, width / 2, height / 2) };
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
  // Where it had got to on the way, too, for a shell sliding along the row.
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
export function leave(
  element: HTMLElement,
  layer: HTMLElement,
  { together = false }: Morph = {},
): HTMLElement {
  const moving = takeOver(element);
  if (moving) return moving;
  // Caught opening: from as much of it as was open.
  const open = opened(element);
  const rect = element.getBoundingClientRect();
  const shell = copyOf(element, true);
  pin(shell, element, layer);
  Object.assign(shell.style, {
    width: `${open?.width ?? rect.width}px`,
    height: `${open?.height ?? rect.height}px`,
    ...(open && { borderRadius: `${open.radius}px` }),
  });
  layer.append(shell);
  // Its content keeps its size, held to the corner, so nothing in it lays out again as the shell
  // around it changes shape; and, caught opening, as scaled as it had got.
  Object.assign(shell.style, { justifyContent: "flex-end", alignItems: "flex-end" });
  const kids = [...element.children];
  [...shell.children].forEach((copy, index) => {
    const child = kids[index];
    if (!(copy instanceof HTMLElement) || !child) return;
    const box = child.getBoundingClientRect();
    const now = getComputedStyle(child);
    Object.assign(copy.style, {
      width: `${box.width}px`,
      height: `${box.height}px`,
      flexShrink: "0",
      ...(now.transform !== "none" && {
        transform: now.transform,
        transformOrigin: now.transformOrigin,
      }),
    });
  });
  // A copy does not keep where it was scrolled to, what was typed or what a canvas (a bot's face)
  // drew: carry them over.
  const copies = shell.querySelectorAll<HTMLElement>("*");
  element.querySelectorAll<HTMLElement>("*").forEach((node, index) => {
    const copy = copies[index];
    if (!copy) return;
    // A new element would play its entrance (a bubble sliding in) again.
    copy.style.animation = "none";
    if (node.scrollTop || node.scrollLeft) copy.scrollTo(node.scrollLeft, node.scrollTop);
    if (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement) {
      const field = copy as HTMLTextAreaElement | HTMLInputElement;
      field.value = node.value;
      // An empty field's placeholder, which the copy may not carry, as text in its colour.
      if (!node.value && node.placeholder) {
        field.value = node.placeholder;
        field.style.color = getComputedStyle(node, "::placeholder").color;
      }
    }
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
    // With the row, its content stays as it goes down with the shape, and the whole shell fades
    // into the rail (`settle`): never an empty box.
    [...shell.children].forEach((child, index) => {
      if (!together)
        child.animate(
          { opacity: [from[index] ?? 1, 0] },
          { duration: duration("fast", true), easing: easing.in, fill: "forwards" },
        );
      else if (child instanceof HTMLElement) child.style.opacity = String(from[index] ?? 1);
    });
  }
  for (const animation of open?.animations ?? []) animation.cancel();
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
export function grow(
  element: HTMLElement,
  layer: HTMLElement,
  from: Box | HTMLElement | null,
  { together = false }: Morph = {},
) {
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
  // A shell another surface left starts to move once that surface's content has gone; moving with
  // the row, it starts at once, the old content fading as it goes.
  const wait = source instanceof HTMLElement && !together ? fading(source) : 0;
  if (source instanceof HTMLElement) {
    shell = source;
    const now = getComputedStyle(shell);
    // A pill's radius is a token far larger than it is: from its real corners, half its width.
    const [w, h] = [parseFloat(now.width), parseFloat(now.height)];
    const round = parseFloat(now.borderTopLeftRadius) || 0;
    start = {
      width: now.width,
      height: now.height,
      borderRadius: round > Math.min(w, h) / 2 ? `${Math.min(w, h) / 2}px` : now.borderRadius,
    };
  } else {
    // The surface's own shell, without its content, in the launcher's shape.
    shell = copyOf(element, false);
    shell.removeAttribute("style");
    start = shapeOf(source);
    Object.assign(shell.style, start);
  }
  // Out of the layer's flow before it joins it, or it would push the surface it measures aside.
  pin(shell, element, layer);
  if (!shell.isConnected) layer.append(shell);
  const { width, height } = element.getBoundingClientRect();
  const time = together ? rowTime() : duration("base");
  // The surface shows once its shell has reached its shape, never at its full size before.
  const shown = time;
  const animations = [
    shell.animate(
      [start, { width: `${width}px`, height: `${height}px`, borderRadius: cornersOf(element) }],
      { duration: time, delay: wait, easing: easing.move, fill: "both" },
    ),
    // The surface waits under its shell, then its content fades in once the shell is open.
    element.animate({ opacity: [0, 0] }, { duration: wait + shown }),
    ...[...element.children].map((child) =>
      child.animate(
        { opacity: [0, 1] },
        { duration: duration("fast"), delay: wait + shown, easing: easing.out, fill: "backwards" },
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
  { together = false }: Morph = {},
): Promise<void> {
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
    [{ width: now.width, height: now.height, borderRadius: now.borderRadius }, shapeOf(to)],
    {
      // With the row it moves at once, on the row's curve, its content fading as it goes.
      duration: together ? rowTime() : duration("base", true),
      delay: together ? 0 : fading(shell),
      easing: together ? easing.move : easing.in,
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

/** A morph that moves with the row of chats, on one timeline with it. */
interface Morph {
  together?: boolean;
}

/**
 * The one timeline the rail, the panel and the row move on: `slow`, on the move curve. Content
 * fades are `fast`. Reduced motion has no movement, only fades.
 */
export const rowTime = () => duration("slow");

const flips = new WeakMap<HTMLElement, Animation>();

/**
 * Where each element is on screen now, as it moves or not: what `slide` moves them from after the
 * page changes.
 */
export function placesOf(elements: Iterable<[string, HTMLElement]>) {
  const places = new Map<string, DOMRect>();
  for (const [key, element] of elements)
    if (element.isConnected && element.checkVisibility())
      places.set(key, element.getBoundingClientRect());
  return places;
}

/**
 * Slides each element from where it was (`before`) to where it is now, by its offset, so nothing
 * in it lays out again on the way. One caught moving carries on from where it had got to.
 */
export function slide(
  elements: Iterable<[string, HTMLElement]>,
  before: Map<string, DOMRect>,
  done?: () => void,
  // How far the row's edge, which they ride, starts from where it ends (it moves on the same
  // timeline): the slide makes up the rest.
  shift = 0,
) {
  const moving: Promise<unknown>[] = [];
  for (const [key, element] of elements) {
    const from = before.get(key);
    flips.get(element)?.cancel();
    flips.delete(element);
    if (!from || !element.animate || reducedMotion()) continue;
    if (!element.isConnected || !element.checkVisibility()) continue;
    const now = element.getBoundingClientRect();
    const x = from.left - now.left - shift;
    const y = from.bottom - now.bottom;
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
    // By its offset, not a transform: on the main thread with the row's edge it rides, which
    // moves by layout, so the two never drift apart a frame (WebKit composites transforms).
    const animation = element.animate(
      { left: [`${x}px`, "0px"], top: [`${y}px`, "0px"] },
      { duration: rowTime(), easing: easing.move },
    );
    flips.set(element, animation);
    animation.onfinish = () => {
      if (flips.get(element) === animation) flips.delete(element);
    };
    moving.push(animation.finished.catch(() => undefined));
  }
  if (done) void Promise.all(moving).then(done);
  return moving.length > 0;
}

/** A shell caught moving stops where it is, to go on from there. */
export function hold(shell: HTMLElement) {
  const now = getComputedStyle(shell);
  const at = {
    width: now.width,
    height: now.height,
    borderRadius: now.borderRadius,
    bottom: now.bottom,
    opacity: now.opacity,
  };
  // Its content as faded as it had got.
  const faded = [...shell.children].map((child) => getComputedStyle(child).opacity);
  for (const animation of shell.getAnimations({ subtree: true })) animation.cancel();
  Object.assign(shell.style, at);
  [...shell.children].forEach((child, index) => {
    if (child instanceof HTMLElement) child.style.opacity = faded[index] ?? "";
  });
}

/**
 * The panel's shell (`leave`) closing onto the rail, which is already back under it at its new
 * size (`to`, measured now): its shape goes to the rail's on the row's timeline, its content going
 * down with it, and all of it fades into the rail, so no frame shows an empty box. `drop` is how
 * much lower the rail stands.
 */
export function settle(shell: HTMLElement, to: Box, drop = 0) {
  if (!shell.animate) return shell.remove();
  if (reducedMotion()) {
    shell.animate(
      { opacity: [Number(getComputedStyle(shell).opacity), 0] },
      { duration: duration("quick", true), easing: easing.in, fill: "forwards" },
    ).onfinish = () => shell.remove();
    return;
  }
  const now = getComputedStyle(shell);
  const time = rowTime();
  shell.animate(
    [
      {
        width: now.width,
        height: now.height,
        borderRadius: now.borderRadius,
        bottom: now.bottom,
      },
      { ...shapeOf(to), bottom: `${parseFloat(now.bottom) - drop}px` },
    ],
    { duration: time, easing: easing.move, fill: "both" },
  ).onfinish = () => shell.remove();
  // Its content goes down with it, to the rail's size, from the corner they share.
  scaleContent(shell, to, time, true);
  // Content and all, so the rail under it shows through as it lands, and nothing is left empty.
  shell.animate(
    { opacity: [Number(now.opacity), 0] },
    { duration: time, easing: easing.in, fill: "both" },
  );
}

const unveiling = new WeakMap<HTMLElement, Animation[]>();

/** How much of `element` is open while it unveils: a box at its bottom-right corner. */
function opened(element: HTMLElement): (Box & { animations: Animation[] }) | undefined {
  const animations = unveiling.get(element)?.filter((a) => a.playState === "running");
  if (!animations?.length) return undefined;
  const { width, height } = element.getBoundingClientRect();
  const now = getComputedStyle(element);
  // Not clipped once it is open, while its shadow still fades in: its own corners then. Sides that
  // match are left out of the computed value, as in any inset.
  const [inset = "", round = now.borderTopLeftRadius] = now.clipPath.split("round");
  const sides = (inset.match(/-?[\d.]+/g) ?? []).map(Number);
  const top = sides[0] ?? 0;
  const left = sides[3] ?? sides[1] ?? top;
  const radius = parseFloat(round) || 0;
  return {
    width: Math.min(width, width - left),
    height: Math.min(height, height - top),
    radius,
    animations,
  };
}

/**
 * The surface itself opens out of `from`, a box at its bottom-right corner (the rail's, or none:
 * a new chat at the row's end), already laid out with everything in it, which fades in as it
 * opens: never an empty frame, and nothing in it lays out again on the way. Its corners go from
 * the box's to its own. `content` and `surface` are how opaque each was already, for one caught
 * closing. `drop` is how much lower the box stands than the surface, which rises from there.
 */
export function unveil(element: HTMLElement, from: Box, content = 0, surface = 1, drop = 0) {
  if (!element.animate) return;
  takeOver(element)?.remove();
  for (const animation of unveiling.get(element) ?? []) animation.cancel();
  unveiling.delete(element);
  if (reducedMotion()) {
    element.animate({ opacity: [0, 1] }, { duration: duration("quick"), easing: easing.out });
    return;
  }
  const { width, height } = element.getBoundingClientRect();
  const top = Math.max(0, height - from.height);
  const left = Math.max(0, width - from.width);
  const round = Math.min(from.radius, from.width / 2, from.height / 2);
  const radius = parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
  const time = rowTime();
  // It is clipped at its own edges, where its content stops: beside a chat, more of it would cover
  // the one before it. Its shadow, outside them, fades in once it is open.
  const animations = [
    element.animate(
      {
        clipPath: [
          `inset(${top}px 0px 0px ${left}px round ${round}px)`,
          `inset(0px 0px 0px 0px round ${radius}px)`,
        ],
      },
      { duration: time, easing: easing.move },
    ),
    element.animate(
      { boxShadow: ["none", getComputedStyle(element).boxShadow] },
      { duration: duration("fast"), delay: time, easing: easing.move, fill: "backwards" },
    ),
    ...[...element.children].map((child) =>
      child.animate(
        { opacity: [content, 1] },
        { duration: time, easing: easing.out, fill: "backwards" },
      ),
    ),
    // Its content is all there from the start, as small as the shape is, growing with it.
    ...scaleContent(element, from, time, false),
  ];
  if (drop)
    animations.push(
      element.animate(
        { translate: [`0px ${drop}px`, "0px 0px"] },
        { duration: time, easing: easing.move },
      ),
    );
  if (surface < 1)
    animations.push(
      element.animate({ opacity: [surface, 1] }, { duration: time, easing: easing.out }),
    );
  unveiling.set(element, animations);
}

/**
 * Scales what is in `element` between its own size and `box`'s, from the bottom-right corner they
 * share, as much as fills the shape on the way (the shape and the scale move on the same curve):
 * `down` to the box, or up from it.
 */
function scaleContent(element: HTMLElement, box: Box, time: number, down: boolean) {
  const outer = element.getBoundingClientRect();
  if (!outer.width || !outer.height) return [];
  const small = Math.min(1, Math.max(box.width / outer.width, box.height / outer.height));
  const keyframes = [`scale(${small})`, "none"];
  if (down) keyframes.reverse();
  return [...element.children].flatMap((child) => {
    if (!(child instanceof HTMLElement)) return [];
    const inner = child.getBoundingClientRect();
    child.style.transformOrigin = `${outer.right - inner.left}px ${outer.bottom - inner.top}px`;
    return [
      child.animate(
        { transform: keyframes },
        { duration: time, easing: easing.move, fill: down ? "forwards" : "backwards" },
      ),
    ];
  });
}

/**
 * A chat closing in the row: it narrows to nothing toward the rail, content and all fading as it
 * goes (never an empty box), its right edge where it is, as the chats before it slide right into the room. `done` hides it at
 * once.
 */
export function shrinkAway(element: HTMLElement, layer: HTMLElement, done: () => void) {
  const shell = leave(element, layer, { together: true });
  done();
  if (!shell.animate) return shell.remove();
  if (reducedMotion()) {
    const last = shell.getAnimations().at(-1);
    if (!last) return shell.remove();
    last.onfinish = () => shell.remove();
    return;
  }
  const now = getComputedStyle(shell);
  const animation = shell.animate(
    [
      {
        width: now.width,
        opacity: 1,
        transform: now.transform === "none" ? "none" : now.transform,
      },
      { width: "0px", opacity: 0, transform: "none" },
    ],
    { duration: rowTime(), easing: easing.move, fill: "both" },
  );
  animation.onfinish = () => shell.remove();
}

const reveals = new WeakMap<HTMLElement, { animation: Animation; from: number; to: number }>();

/**
 * The rail grown taller or shorter (a face back in it, or gone): its top edge moves from where it
 * was, border, shadow and dot with it, its faces held to its foot and shown as far as it is open.
 * Drawn again on the way, it carries on. Returns its height once it is there.
 */
export function reveal(element: HTMLElement, was: number | null) {
  const running = reveals.get(element);
  const shown = element.getBoundingClientRect().height;
  const at = running?.animation.currentTime ?? 0;
  running?.animation.cancel();
  reveals.delete(element);
  const to = element.getBoundingClientRect().height;
  if (was === null || !element.animate || reducedMotion()) return to;
  const same = !!running && Math.abs(running.to - to) < 0.5;
  const from = same ? running.from : running ? shown : was;
  if (Math.abs(to - from) < 0.5) return to;
  const timing = { duration: rowTime(), easing: easing.move };
  const animation = element.animate(
    { height: [`${from}px`, `${to}px`], alignItems: ["flex-end", "flex-end"] },
    timing,
  );
  const up = Math.max(0, to - from);
  const faces = element.firstElementChild?.animate(
    { clipPath: [`inset(${up}px 0px 0px 0px round 14px)`, "inset(0px 0px 0px 0px round 14px)"] },
    timing,
  );
  if (same) {
    animation.currentTime = at;
    if (faces) faces.currentTime = at;
  }
  animation.oncancel = () => faces?.cancel();
  animation.onfinish = () => reveals.delete(element);
  reveals.set(element, { animation, from, to });
  return to;
}

/** Where each face of the rail is, up from its foot, and how big: what `moveFaces` starts from. */
export type FacePlaces = Map<string, { up: number; size: number }>;

/**
 * The rail's faces go from where they were (`before`) to where they are now, at the size they were
 * (one face alone is bigger than one in a stack), and a new one fades in. Returns where they are;
 * null while the rail is hidden.
 */
export function moveFaces(faces: HTMLElement, before: FacePlaces | null): FacePlaces | null {
  const rail = faces.parentElement;
  if (!rail?.offsetHeight) return null;
  const places: FacePlaces = new Map();
  for (const circle of faces.children) {
    if (!(circle instanceof HTMLElement)) continue;
    const face = circle.firstElementChild;
    const now = {
      up: rail.clientHeight - circle.offsetTop - circle.offsetHeight / 2,
      size: face instanceof HTMLElement ? face.offsetWidth : circle.offsetWidth,
    };
    const key = circle.dataset["face"] ?? "";
    places.set(key, now);
    if (!before || !circle.animate || reducedMotion()) continue;
    const timing = { duration: rowTime(), easing: easing.move };
    const was = before.get(key);
    if (!was) circle.animate({ opacity: [0, 1] }, timing);
    else {
      if (Math.abs(now.up - was.up) >= 0.5)
        circle.animate({ transform: [`translateY(${now.up - was.up}px)`, "none"] }, timing);
      if (face && now.size !== was.size)
        face.animate({ transform: [`scale(${was.size / now.size})`, "none"] }, timing);
    }
    // Under a new face the gap between them is this circle's own (its ::after) until that one is
    // there, so it moves with it and no ring fades in across it. Alone it was whole: the gap comes up
    // from below.
    const next = circle.nextElementSibling;
    if (next instanceof HTMLElement && !before.has(next.dataset["face"] ?? "")) {
      const below = was && now.size !== was.size ? now.up - was.up : 0;
      circle.animate(
        { opacity: [1, 1], transform: [`translateY(${below}px)`, "none"] },
        { ...timing, pseudoElement: "::after" },
      );
      next.animate({ borderColor: ["transparent", "transparent"] }, timing);
    }
  }
  return places;
}

// Each bot's face as last drawn, by name, from one page's dock to the next one's.
const looks = new Map<string, HTMLElement>();
const FACE = "[data-bot-character]";

/** A face as it is drawn now: its body (a canvas, which a copy leaves blank) and its eyes over it. */
const copyFace = (drawn: Element) => {
  const copy = drawn.cloneNode(true) as HTMLElement;
  const from = drawn.querySelector("canvas");
  if (from) copy.querySelector("canvas")?.getContext("2d")?.drawImage(from, 0, 0);
  return copy;
};

/** Keeps the faces in a dock about to go: the largest drawn of each bot. */
export function keepLooks(dock: HTMLElement | null) {
  const largest = new Map<string, { width: number; drawn: Element }>();
  for (const face of dock?.querySelectorAll<HTMLElement>(FACE) ?? []) {
    const drawn = face.firstElementChild;
    const canvas = drawn?.querySelector("canvas");
    const name = face.dataset["botCharacter"];
    if (!drawn || !canvas?.width || !canvas.height || !name) continue;
    // One in a chat put away may never have been drawn.
    if (!face.checkVisibility()) continue;
    if (canvas.width > (largest.get(name)?.width ?? 0))
      largest.set(name, { width: canvas.width, drawn });
  }
  for (const [name, { drawn }] of largest) looks.set(name, copyFace(drawn));
}

/**
 * A new page brings a new dock, whose faces draw themselves a frame after it shows: until then each
 * is the one an earlier dock had (`keepLooks`), in the rail, in the chats' headers and beside their
 * messages, so none is ever an empty circle.
 */
export function showLooks(dock: HTMLElement | null) {
  const places = [...(dock?.querySelectorAll<HTMLElement>(FACE) ?? [])].flatMap((face) => {
    const look = looks.get(face.dataset["botCharacter"] ?? "");
    const drawn = face.firstElementChild;
    const box = drawn?.querySelector("canvas") && drawn.getBoundingClientRect();
    // Only those on screen: a long chat has a face beside many of its messages.
    if (!look || !box?.width || box.bottom < 0 || box.top > innerHeight) return [];
    return [{ face, look, box, around: face.getBoundingClientRect() }];
  });
  const stills = places.map(({ face, look, box, around }) => {
    const still = copyFace(look);
    face.style.position = "relative";
    // At this face's size, whatever size it was drawn at.
    still.style.setProperty("--supervisor-size", `${box.width}px`);
    Object.assign(still.style, {
      position: "absolute",
      left: `${box.left - around.left}px`,
      top: `${box.top - around.top}px`,
    });
    face.append(still);
    return still;
  });
  const clear = () => {
    for (const still of stills) still.remove();
  };
  // Their own are drawn in the first frame; the second one shows them.
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(clear);
  });
  return () => {
    cancelAnimationFrame(frame);
    clear();
  };
}

const covers = new WeakMap<HTMLElement, { animation: Animation; from: number; to: number }>();

/**
 * What covers the chats going past the row's left edge, as a chat or the panel opens or closes: it
 * is as long as what is past the edge at each moment, on the chats' own timeline, so it comes only
 * once the first of them gets there. `from` and `to` are how far past it they are; below 0, how
 * far short of it.
 */
export function moveCover(fade: HTMLElement, from: number, to: number, cover: number) {
  const blur = fade.querySelector<HTMLElement>(':scope > [data-edge-blur="start"]');
  if (!blur?.animate) return;
  const last = covers.get(fade);
  // Caught on the way, it goes on from where the chats had got to.
  const progress =
    last?.animation.playState === "running"
      ? last.animation.effect?.getComputedTiming().progress
      : null;
  const at = last && progress != null ? last.from + (last.to - last.from) * progress : from;
  covers.delete(fade);
  last?.animation.cancel();
  if (reducedMotion() || at === to || (at <= 0 && to <= 0)) return;
  const length = (past: number) => `${Math.min(cover, Math.max(0, past))}px`;
  // The easing is the whole move's, so between these it is straight: nothing, then growing with
  // what is past the edge, then its full length.
  const offsets = [0, cover]
    .map((past) => (past - at) / (to - at))
    .filter((offset) => offset > 0 && offset < 1)
    .sort((a, b) => a - b);
  const animation = blur.animate(
    [0, ...offsets, 1].map((offset) => ({ offset, width: length(at + (to - at) * offset) })),
    { duration: rowTime(), easing: easing.move },
  );
  // There until it has gone, though nothing is past the edge any more.
  blur.style.display = "block";
  covers.set(fade, { animation, from: at, to });
  const done = () => {
    if ((covers.get(fade)?.animation ?? animation) === animation) blur.style.display = "";
  };
  for (const event of ["finish", "cancel"]) animation.addEventListener(event, done);
}

/** A chat back with its page is there as it was: its messages do not rise into it again. */
export function skipEntrances(chat: HTMLElement) {
  if (!chat.getAnimations) return;
  for (const animation of chat.getAnimations({ subtree: true }))
    if (
      animation instanceof CSSAnimation &&
      (animation.effect as KeyframeEffect).target?.matches("[data-bubble-row]")
    )
      animation.finish();
}
