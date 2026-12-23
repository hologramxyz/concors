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

/** As much as a growing bubble adds in a frame or two: followed at once rather than glided. */
const STEP = 32;

const glides = new WeakMap<HTMLElement, () => void>();

/** Whether `log` is gliding to its end: its scroll events are the glide's, not the person's. */
export function gliding(log: HTMLElement) {
  return glides.has(log);
}

/** The distance from where `log` is scrolled to its end. */
const gap = (log: HTMLElement) => log.scrollHeight - log.clientHeight - log.scrollTop;

/** Brings `log` to its end: at once for a step a growing bubble adds, gliding for a row. */
export function followEnd(log: HTMLElement) {
  if (glides.has(log)) return;
  const left = gap(log);
  if (left <= 0) return;
  if (left <= STEP || reducedMotion()) {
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
