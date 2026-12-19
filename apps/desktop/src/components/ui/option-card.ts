import { cn } from "cn";

/**
 * An option card's surface: a soft fill and no edge at rest, a step lighter under the pointer, and
 * the 1px ink edge once it is the one selected. The edge's width is always there, so nothing moves.
 */
export function optionCard(selected: boolean) {
  return cn(
    "border bg-fill-control",
    selected ? "border-fg-primary" : "border-transparent hover:bg-fill-active",
  );
}
