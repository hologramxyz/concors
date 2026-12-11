import * as React from "react";
import { cn } from "cn";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        // A field is a faint fill of the text colour inside an outline that reaches 3:1 on any surface.
        // A click steps the outline up a shade; keyboard focus (Tab) draws the focus ring.
        "border-field focus:border-field-focus h-8 w-full min-w-0 rounded-ds-md border bg-fill-control px-2.5 py-1 text-sm text-fg-primary transition-[background-color,box-shadow] duration-(--ds-motion-duration-hover) outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-fg-tertiary hover:bg-fill-active disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-status-danger aria-invalid:ring-2 aria-invalid:ring-status-danger data-[keyboard-focus]:border-focus data-[keyboard-focus]:ring-2 data-[keyboard-focus]:ring-focus",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
