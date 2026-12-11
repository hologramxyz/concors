import * as React from "react";
import { cn } from "cn";

/**
 * A scrolling area whose top and bottom edges fade over 12px (--ds-edge-fade), so a line leaving
 * the view fades instead of being cut mid-line. The fade is a mask (transparency only, no colour),
 * the one gradient the design system allows, and it sits inside the area's own padding, so at rest
 * nothing is faded.
 */
function ScrollArea({
  fade = true,
  className,
  style,
  ...props
}: React.ComponentProps<"div"> & { fade?: boolean }) {
  return (
    <div
      data-slot="scroll-area"
      className={cn(
        "min-h-0 overflow-y-auto overscroll-contain",
        fade && "py-(--ds-edge-fade)",
        className,
      )}
      style={
        fade
          ? {
              maskImage:
                "linear-gradient(to bottom, transparent, #000 var(--ds-edge-fade), #000 calc(100% - var(--ds-edge-fade)), transparent)",
              ...style,
            }
          : style
      }
      {...props}
    />
  );
}

export { ScrollArea };
