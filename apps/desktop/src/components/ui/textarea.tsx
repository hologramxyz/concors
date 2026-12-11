import * as React from "react";
import { cn } from "cn";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // A field is a faint fill of the text colour inside an outline that reaches 3:1 on any surface;
        // focus turns the outline into the focus ring (ink in light, yellow in dark).
        "border-field flex field-sizing-content min-h-16 w-full rounded-ds-md border bg-fill-control px-2.5 py-2 text-sm text-fg-primary transition-[background-color,box-shadow] duration-(--ds-motion-duration-hover) outline-none placeholder:text-fg-tertiary hover:bg-fill-active focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-status-danger aria-invalid:ring-2 aria-invalid:ring-status-danger",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
