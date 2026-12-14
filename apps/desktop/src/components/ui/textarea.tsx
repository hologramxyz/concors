import * as React from "react";
import { cn } from "cn";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // A field is a faint fill of the text colour inside an outline that reaches 3:1 on any surface.
        // Every edge is 1px: a click steps it up a shade; keyboard focus (Tab) makes it full ink
        // (white in dark); an invalid field keeps its 1px danger edge, focused or not.
        "flex field-sizing-content min-h-16 w-full rounded-ds-sm border border-border-field bg-fill-control px-2.5 py-2 text-sm text-fg-primary transition-[background-color,box-shadow] duration-(--ds-motion-duration-hover) outline-none placeholder:text-fg-tertiary hover:bg-fill-active focus:border-border-field-focus disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-status-danger aria-invalid:focus:border-status-danger data-[keyboard-focus]:border-focus aria-invalid:data-[keyboard-focus]:border-status-danger",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
