import { cn } from "cn";

/**
 * The dot on the top-right corner of a 16px mark, such as an agent's provider mark: 6px, in its
 * meaning's colour (yellow when it needs the person, red when it failed, ink, white in dark, when
 * there is only something new), cut out of the mark by a 2px ring of the surface it sits on. Put it
 * last inside a `relative` box of the mark's own size; what it means is said beside it, in words.
 */
export function IconBadge({
  color,
  surface,
}: {
  /** The dot's background class. */
  color: string;
  /** The background class of what the mark sits on. */
  surface: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-icon-badge=""
      className={cn(
        "pointer-events-none absolute -top-[4px] -right-[4px] flex size-[10px] items-center justify-center rounded-full",
        surface,
        "shadow-none",
      )}
    >
      <span className={cn("size-[6px] rounded-full", color)} />
    </span>
  );
}
