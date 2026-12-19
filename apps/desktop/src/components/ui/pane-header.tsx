import type { ComponentProps } from "react";
import { cn } from "cn";

/**
 * The header row at the top of a split pane and of a side panel (docs/design-system/layout.md): an
 * icon, a title on one line, then its controls. One height for both, so wherever two of them are
 * side by side they are one row and the line between them runs on to the top.
 */
export function PaneHeader({ className, ...props }: ComponentProps<"header">) {
  return (
    <header className={cn("flex h-9 shrink-0 items-center gap-1 px-2", className)} {...props} />
  );
}

/** The 20px box its icon sits in, with the 16px icon in the secondary colour. */
export function PaneHeaderIcon({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "mx-1 flex size-5 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-ds-icon-md",
        className,
      )}
      {...props}
    />
  );
}

/** One of its controls: the 14px icon on a 4px padding. */
export function PaneHeaderButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "shrink-0 rounded p-1 hover:bg-muted disabled:opacity-40 [&_svg]:size-ds-icon-sm",
        className,
      )}
      {...props}
    />
  );
}
