import type { ComponentProps } from "react";
import { cn } from "cn";

/**
 * A switch: a 28 × 16 pill track with a 12px knob. Off, a neutral grey track (the tertiary text
 * colour, 3:1 on any surface) with the raised surface's knob on the left; on, the action colour
 * (ink, white in dark) with the on-action knob on the right. Disabled at 40%. Monochrome, never
 * yellow.
 */
function Switch({
  checked,
  onCheckedChange,
  className,
  onClick,
  ...props
}: Omit<ComponentProps<"button">, "onChange"> & {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-slot="switch"
      data-state={checked ? "on" : "off"}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onCheckedChange?.(!checked);
      }}
      className={cn(
        "inline-flex h-ds-4 w-(--ds-size-control) shrink-0 cursor-pointer items-center rounded-(--ds-button-radius) p-[2px] transition-colors duration-(--ds-motion-duration-hover) outline-none focus-visible:ring-1 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-(--ds-opacity-40)",
        checked ? "bg-action" : "bg-fg-tertiary",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        data-slot="switch-knob"
        className={cn(
          "size-ds-3 rounded-(--ds-button-radius) transition-transform duration-(--ds-motion-duration-hover) motion-reduce:transition-none",
          checked ? "translate-x-ds-3 bg-on-action" : "bg-surface-raised",
        )}
      />
    </button>
  );
}

export { Switch };
