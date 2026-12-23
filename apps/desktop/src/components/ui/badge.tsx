import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";

const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-ds-pill border border-transparent text-xs font-medium whitespace-nowrap transition-colors duration-(--ds-motion-duration-fast) focus-visible:ring-1 focus-visible:ring-focus has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-ds-icon-xs!",
  {
    variants: {
      variant: {
        // Ink (white in dark), never the brand: a badge is a label, not an action.
        default: "bg-selected text-on-selected [a]:hover:opacity-90",
        secondary: "bg-fill-active text-fg-secondary [a]:hover:text-fg-primary",
        destructive: "bg-status-danger-bg text-status-danger [a]:hover:bg-status-danger/20",
        outline:
          "text-fg-primary shadow-[inset_0_0_0_1px_var(--ds-border-control)] [a]:hover:bg-fill-hover",
        ghost: "text-fg-secondary hover:bg-fill-hover",
        link: "text-fg-primary underline underline-offset-4",
      },
      size: {
        default: "h-[22px] px-2",
        // Inside a menu or picker row, whose content is 20 tall: the row keeps its 32.
        sm: "h-ds-5 px-ds-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Badge({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      data-size={size}
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
