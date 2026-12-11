import * as React from "react";
import { cn } from "cn";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // A field is a faint fill of the text colour with no outline; focus draws the focus ring.
        "flex field-sizing-content min-h-16 w-full rounded-ds-md border border-transparent bg-fill-control px-2.5 py-2 text-ds-14 text-fg-primary transition-[background-color,box-shadow] duration-(--ds-motion-duration-hover) outline-none placeholder:text-fg-tertiary hover:bg-fill-active focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-status-danger",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
