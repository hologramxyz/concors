import * as React from "react";
import { cn } from "cn";

/** The label above a group. Groups are set apart by space (20 to 24px), not by a line. */
function SectionLabel({ className, ...props }: React.ComponentProps<"h3">) {
  return (
    <h3
      data-slot="section-label"
      className={cn("px-ds-2 text-ds-12 font-medium text-fg-secondary", className)}
      {...props}
    />
  );
}

export { SectionLabel };
