import * as React from "react";
import { cn } from "cn";

/**
 * A neutral frosted layer for floating and edge layers only: menus, popovers, toasts, tooltips,
 * the composer, the sidebar. Translucent with a backdrop blur, a 1px highlight along its top edge and one
 * ambient shadow; never a coloured backdrop. Solid under prefers-reduced-transparency. Never put
 * one inside a scrolling list, and keep to three on screen at once.
 */
function GlassSurface({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="glass-surface"
      className={cn("rounded-ds-lg ds-glass text-fg-primary", className)}
      {...props}
    />
  );
}

export { GlassSurface };
