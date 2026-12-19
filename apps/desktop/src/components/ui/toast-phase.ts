/**
 * A toast's life, apart from how it is drawn: shown, leaving (still mounted, playing its exit), or
 * gone. A toast that is closed stays mounted until its exit animation ends, so nothing has to copy
 * it to animate it out. With reduced motion, or no exit time, it goes at once.
 */
export type ToastPhase = "shown" | "leaving" | "gone";

export function nextToastPhase(phase: ToastPhase, open: boolean, instantExit: boolean): ToastPhase {
  if (open) return "shown";
  if (phase === "gone") return "gone";
  return instantExit ? "gone" : "leaving";
}
