import * as React from "react";
import { cn } from "cn";

import { EdgeBlur } from "./edge-blur";
import { useScrollEdges } from "./scroll-edges";

/**
 * A scrolling area whose top and bottom edges fade over 12px (--ds-edge-fade), so a line leaving
 * the view fades instead of being cut mid-line, and blur progressively over 32px while content
 * sits under them (EdgeBlur). The fade is a mask (transparency only, no colour), the one gradient
 * the design system allows, and it sits inside the area's own padding, so at rest nothing is
 * faded or blurred.
 */
function ScrollArea({
  fade = true,
  className,
  style,
  ref,
  children,
  ...props
}: React.ComponentProps<"div"> & { fade?: boolean }) {
  const own = React.useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(own);
  const setRef = (node: HTMLDivElement | null) => {
    own.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };
  return (
    <div
      data-slot="scroll-area"
      ref={setRef}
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
    >
      {fade && <EdgeBlur edge="top" sticky shown={edges.top} />}
      {children}
      {fade && <EdgeBlur edge="bottom" sticky shown={edges.bottom} />}
    </div>
  );
}

export { ScrollArea };
