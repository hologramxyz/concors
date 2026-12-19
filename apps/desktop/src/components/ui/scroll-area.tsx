import * as React from "react";
import { cn } from "cn";

import { EdgeFade } from "./edge-fade";

/**
 * A scrolling area whose top and bottom fade while content sits past them (EdgeFade). `className`
 * sizes and colours the area; everything else goes to the element that scrolls.
 */
function ScrollArea({
  size = "small",
  className,
  ref,
  children,
  ...props
}: React.ComponentProps<"div"> & { size?: "small" | "large" }) {
  const own = React.useRef<HTMLDivElement>(null);
  const setRef = (node: HTMLDivElement | null) => {
    own.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };
  return (
    <div data-slot="scroll-area" className={cn("flex min-h-0 flex-col overflow-hidden", className)}>
      <EdgeFade scroller={own} size={size} className="flex-1 bg-inherit">
        <div ref={setRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" {...props}>
          {children}
        </div>
      </EdgeFade>
    </div>
  );
}

export { ScrollArea };
