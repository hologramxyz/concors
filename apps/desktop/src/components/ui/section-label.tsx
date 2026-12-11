import * as React from "react";
import { cn } from "cn";

/**
 * The label above a group: the same size as the rows under it, set apart by weight and full text
 * strength, not by size. Groups are set apart by space (20 to 24px), not by a line.
 */
function SectionLabel({ className, ...props }: React.ComponentProps<"h3">) {
  return (
    <h3
      data-slot="section-label"
      className={cn("px-ds-2 text-[length:var(--text-ui)] font-medium text-fg-primary", className)}
      {...props}
    />
  );
}

export { SectionLabel };
