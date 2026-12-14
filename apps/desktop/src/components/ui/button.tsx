import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";

// Every text action uses the same spacing, regardless of its color variant.
// Use pixels because the app's 13px root makes rem-based heights smaller than expected.
// Every button is a pill (design system: button-radius, the pill), icon-only ones included; the
// square corner preference squares them. The radius is set once on the base class: the class
// merger does not know a token radius is a radius, so a second radius class beside it would win in
// the stylesheet's order.
const actionSize =
  "h-auto min-h-[28px] max-w-full gap-[6px] px-[8px] py-[4px] text-[length:var(--text-ui)] leading-[20px] text-center whitespace-normal [&_svg:not([class*='size-'])]:size-3.5";
// The one large text action: 40px tall (7px + 24px line + 7px + the 1px border), the 16px text
// size. Phones keep their 44px floor for every button.
const largeActionSize =
  "h-auto min-h-[40px] max-w-full gap-[8px] px-[16px] py-[7px] text-[length:var(--text-lg)] leading-[24px] text-center whitespace-normal [&_svg:not([class*='size-'])]:size-4";
const compactIconSize = "size-[28px] [&_svg:not([class*='size-'])]:size-3.5";

// Only colors, the focus ring and the press scale animate, on the design system's hover timing.
// Only colors and the focus ring animate. Fading the disabled opacity while a busy label resizes
// its neighbour (Not now beside Update and restart → Installing…) left a full-opacity copy of the
// neighbour at its old place in the Mac app's WebKit, over the dialog's blurred backdrop.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-(--ds-button-radius) border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,scale] duration-(--ds-motion-duration-hover) ease-ds-standard outline-none select-none focus-visible:ring-1 focus-visible:ring-focus active:not-aria-[haspopup]:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 motion-reduce:active:scale-100 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // The primary action: ink with white text (white with ink text in dark), never yellow.
        // Disabled, it turns neutral grey. Its 1px focus edge stands 2px off, so an ink edge does not
        // merge into an ink button.
        default:
          "bg-action text-on-action hover:bg-action-hover focus-visible:ring-0 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid active:bg-action-pressed disabled:bg-surface-disabled disabled:text-fg-disabled disabled:opacity-100",
        // A faint fill of the text colour, visible on any surface; no outline (spacing over lines).
        outline:
          "bg-fill-control text-fg-primary hover:bg-fill-active aria-expanded:bg-fill-active",
        secondary:
          "bg-fill-control text-fg-primary hover:bg-fill-active aria-expanded:bg-fill-active",
        ghost: "text-fg-primary hover:bg-fill-hover aria-expanded:bg-fill-hover",
        destructive:
          "bg-status-danger-bg text-status-danger hover:bg-status-danger/20 focus-visible:ring-status-danger",
        link: "text-fg-primary underline decoration-fg-tertiary underline-offset-4 hover:decoration-fg-primary",
      },
      size: {
        default: actionSize,
        xs: actionSize,
        sm: actionSize,
        lg: actionSize,
        xl: largeActionSize,
        icon: compactIconSize,
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": compactIconSize,
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
