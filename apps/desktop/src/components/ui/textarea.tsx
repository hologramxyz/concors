import * as React from "react";
import { cn } from "cn";

import { fieldEdge } from "./field";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // The field's states (field.ts): marked by its fill, a faint edge that steps up under the
        // pointer, the full-ink edge on focus, the danger edge when invalid.
        fieldEdge,
        "flex field-sizing-content min-h-16 w-full rounded-ds-sm px-(--ds-space-2) py-[5px] text-ui text-fg-primary outline-none placeholder:text-fg-tertiary",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
