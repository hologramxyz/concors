import * as React from "react";
import { cn } from "cn";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        // A field is a faint fill of the text colour with no outline; focus draws the focus ring.
        "h-8 w-full min-w-0 rounded-ds-md border border-transparent bg-fill-control px-2.5 py-1 text-ds-14 text-fg-primary transition-[background-color,box-shadow] duration-(--ds-motion-duration-hover) outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-fg-tertiary hover:bg-fill-active focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:ring-2 aria-invalid:ring-status-danger",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
