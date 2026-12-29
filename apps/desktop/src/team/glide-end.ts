import { duration, outCurve, reducedMotion } from "@/lib/motion";

/**
 * Keeps a bot conversation's log at its end as what is at its foot grows, without jumping.
 *
 * A row that arrives (your message when you send, a reply that arrives whole) rises in on the
 * entrance's length and curve (`base`, `out`: ARRIVE in bot-bubbles.tsx), and the log glides up by
 * its height on the same ones, so the new row and the scroll are one movement. The glide aims at the
 * end on every frame, so a row that takes its room mid-glide (the working row under your message)
 * is part of the same movement rather than a second one.
 *
 * A bubble growing a few pixels a frame (useBubbleGrow) is followed at once, so its foot stays put.
 * A person who scrolls mid-glide takes over: the glide stops where it is. Reduced motion goes
 * straight to the end.
 */

/**
 * As much as a growing bubble adds in a frame (its height eases a line at a time): followed at once.
 * Anything more is a row arriving, even a short one (a checklist's one line), and glides.
 */
const STEP = 12;

const glides = new WeakMap<HTMLElement, () => void>();

/** Whether `log` is gliding to its end: its scroll events are the glide's, not the person's. */
export function gliding(log: HTMLElement) {
  return glides.has(log);
}

/** The distance from where `log` is scrolled to its end. */
const gap = (log: HTMLElement) => log.scrollHeight - log.clientHeight - log.scrollTop;

/** How close to its end a log counts as at it. */
const NEAR = 56;

/**
 * Whether the reader is at the log's end after it scrolled, `left` from its end. Only scrolling
 * `up` leaves the end: a reply that grew by more than NEAR since the log was last brought to its
 * end is not the reader going anywhere, and the log follows it (observeFoot).
 */
export function atEnd(left: number, up: boolean, was: boolean) {
  // Going up never brings the reader to the end: one who has left it (goesBack) is still away
  // however little they have moved.
  // The very end is the end all the same: a log that grew taller is brought there with no scroll
  // of theirs, and has nowhere further to go to say so.
  if (up) return was ? left < NEAR : left < 1;
  return left < NEAR || was;
}

const BACK = new Set(["ArrowUp", "PageUp", "Home"]);

/**
 * Whether what the reader did to the log is them going back up it: the wheel turned up, a touch
 * dragging it down by `drag`, or a key that goes up. The log's own scroll cannot say so while a reply is being
 * written, since the log is brought to its end in the same frame and never moves up on the whole.
 */
export function goesBack(input: { type: string; deltaY?: number; key?: string }, drag = 0) {
  if (input.type === "wheel") return (input.deltaY ?? 0) < 0;
  if (input.type === "keydown") return BACK.has(input.key ?? "");
  // A finger moving down the screen pulls what is above into view; one moving up asks for what
  // is below, which at the end is nothing.
  return input.type === "touchmove" && drag > 0;
}

/** Brings `log` to its end: at once for a step a growing bubble adds, gliding for a row. */
export function followEnd(log: HTMLElement) {
  if (glides.has(log)) return;
  const left = gap(log);
  if (left <= 0) return;
  // A bubble growing (useBubbleGrow's data-growing) eases its own height: the log keeps to its edge
  // on every frame, in the bubble's own steps, rather than gliding behind it.
  if (left <= STEP || reducedMotion() || log.querySelector("[data-growing]")) {
    log.scrollTop = log.scrollHeight;
    return;
  }
  glideToEnd(log);
}

/** Glides `log` to its end on the entrance's length and curve; returns what stops it. */
export function glideToEnd(log: HTMLElement) {
  glides.get(log)?.();
  const from = log.scrollTop;
  const length = duration("base");
  const start = performance.now();
  let request = 0;
  const stop = () => {
    cancelAnimationFrame(request);
    log.removeEventListener("wheel", stop);
    log.removeEventListener("touchstart", stop);
    log.removeEventListener("keydown", stop);
    glides.delete(log);
  };
  const step = (now: number) => {
    const time = Math.min(1, (now - start) / length);
    const end = log.scrollHeight - log.clientHeight;
    log.scrollTop = Math.round(from + (end - from) * outCurve(time));
    if (time < 1) request = requestAnimationFrame(step);
    else stop();
  };
  glides.set(log, stop);
  log.addEventListener("wheel", stop, { passive: true });
  log.addEventListener("touchstart", stop, { passive: true });
  log.addEventListener("keydown", stop);
  request = requestAnimationFrame(step);
  return stop;
}

/**
 * Keeps the log around `column` (its parent) at its end while `atEnd()` says the reader is there:
 * as the column grows (followEnd), and as the log itself gets shorter or taller, when the composer
 * under it changes height with a longer draft: its last line stays in view in the same frame.
 * Returns what stops it.
 */
export function observeFoot(column: HTMLElement, atEnd: () => boolean) {
  const log = column.parentElement;
  if (!log) return () => undefined;
  // The log's height when last seen: only a real change in it is the composer's, followed at once.
  // An observer reports the log with the column on their first look, and with the column growing
  // when the log's height has not changed at all: that growth glides.
  let height = log.clientHeight;
  const observer = new ResizeObserver(() => {
    const shorter = height - log.clientHeight;
    height = log.clientHeight;
    if (!atEnd()) return;
    // The composer, or a card over it, changed height at once: the log keeps its end at once too.
    if (shorter && !gliding(log)) log.scrollTop = log.scrollHeight;
    else followEnd(log);
  });
  observer.observe(column);
  observer.observe(log);
  return () => observer.disconnect();
}
