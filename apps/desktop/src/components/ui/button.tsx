import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { Slot } from "radix-ui";

// The size scale (design-system/tokens.ts: size.control-*): sm 24 (12 text, inline and toolbar),
// md 28 (14 text, the default), lg 32 (14 text, page actions), xl 40 (16 text, empty states and
// onboarding). Icon-only buttons are squares of the same heights; the icon is 14 in sm, 16 in md and
// lg, 20 in xl. A label stays on one line and truncates with an ellipsis at the button's width.
// Classes read the tokens as `h-(--…)` so the class merger knows them for what they are, and a
// height or padding passed in still replaces them.
// Every button is a pill (design system: button-radius, the pill), icon-only ones included; the
// square corner preference squares them. The radius is set once on the base class: the class
// merger does not know a token radius is a radius, so a second radius class beside it would win in
// the stylesheet's order.
const oneLine = "max-w-full overflow-hidden whitespace-nowrap text-center";
// Written out in full: Tailwind only generates classes it finds whole in the source.
const icon = {
  sm: "[&_svg:not([class*='size-'])]:size-(--ds-size-icon-sm)",
  md: "[&_svg:not([class*='size-'])]:size-(--ds-size-icon-md)",
  lg: "[&_svg:not([class*='size-'])]:size-(--ds-size-icon-lg)",
};
const sizes = {
  sm: `h-(--ds-size-control-sm) gap-(--ds-space-1) px-(--ds-space-2) text-[length:var(--ds-font-size-12)] leading-(--ds-font-leading-12) ${oneLine} ${icon.sm}`,
  md: `h-(--ds-size-control) gap-(--ds-space-2) px-(--ds-space-2) text-[length:var(--ds-font-size-14)] leading-(--ds-font-leading-14) ${oneLine} ${icon.md}`,
  lg: `h-(--ds-size-control-lg) gap-(--ds-space-2) px-(--ds-space-3) text-[length:var(--ds-font-size-14)] leading-(--ds-font-leading-14) ${oneLine} ${icon.md}`,
  xl: `h-(--ds-size-control-xl) gap-(--ds-space-2) px-(--ds-space-4) text-[length:var(--ds-font-size-16)] leading-(--ds-font-leading-16) ${oneLine} ${icon.lg}`,
  "icon-sm": `size-(--ds-size-control-sm) ${icon.sm}`,
  icon: `size-(--ds-size-control) ${icon.md}`,
  "icon-lg": `size-(--ds-size-control-lg) ${icon.md}`,
  "icon-xl": `size-(--ds-size-control-xl) ${icon.lg}`,
};

// Only colors, the focus ring and the press scale animate, on the design system's hover timing.
// Only colors and the focus ring animate. Fading the disabled opacity while a busy label resizes
// its neighbour (Not now beside Update and restart → Installing…) left a full-opacity copy of the
// neighbour at its old place in the Mac app's WebKit, over the dialog's blurred backdrop.
const buttonVariants = cva(
  "group/button inline-flex shrink-0 cursor-pointer items-center justify-center rounded-(--ds-button-radius) border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,scale] duration-(--ds-motion-duration-fast) ease-ds-out outline-none select-none focus-visible:ring-1 focus-visible:ring-focus active:not-aria-[haspopup]:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 motion-reduce:active:scale-100 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0",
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
        // The next step on a Needs you card, and nothing else: the attention colour with its own ink
        // or white. A little ink under the pointer, which the text on it stays readable over.
        attention:
          "bg-attention text-on-attention hover:bg-[color-mix(in_srgb,var(--ds-attention)_94%,var(--ds-color-ink))]",
        secondary:
          "bg-fill-control text-fg-primary hover:bg-fill-active aria-expanded:bg-fill-active",
        ghost: "text-fg-primary hover:bg-fill-hover aria-expanded:bg-fill-hover",
        destructive:
          "bg-status-danger-bg text-status-danger hover:bg-status-danger/20 focus-visible:ring-status-danger",
        link: "text-fg-primary underline decoration-fg-tertiary underline-offset-4 hover:decoration-fg-primary",
      },
      size: {
        sm: sizes.sm,
        md: sizes.md,
        lg: sizes.lg,
        xl: sizes.xl,
        "icon-sm": sizes["icon-sm"],
        icon: sizes.icon,
        "icon-lg": sizes["icon-lg"],
        "icon-xl": sizes["icon-xl"],
        // Older names, on the scale: default is md, xs is sm, icon-xs is icon-sm.
        default: sizes.md,
        xs: sizes.sm,
        "icon-xs": sizes["icon-sm"],
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "md",
  asChild = false,
  children,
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
    >
      {asChild ? children : oneLineLabel(children)}
    </Comp>
  );
}

/**
 * Text in a button truncates on one line: each run of text (adjacent strings and numbers, so
 * `Merge #{number}` stays one run) gets one box that can shrink.
 */
function oneLineLabel(children: React.ReactNode): React.ReactNode {
  const flat: React.ReactNode[] = [];
  // toArray keys every element, so the list renders without key warnings.
  const walk = (nodes: React.ReactNode) => {
    for (const child of React.Children.toArray(nodes)) {
      if (
        React.isValidElement<{ children?: React.ReactNode }>(child) &&
        child.type === React.Fragment
      )
        walk(child.props.children);
      else flat.push(child);
    }
  };
  walk(children);
  const out: React.ReactNode[] = [];
  let run = "";
  const close = () => {
    if (run)
      out.push(
        <span key={`text-${out.length}`} className="min-w-0 truncate">
          {run}
        </span>,
      );
    run = "";
  };
  for (const child of flat) {
    if (typeof child === "string" || typeof child === "number") run += String(child);
    else {
      close();
      out.push(child);
    }
  }
  close();
  return out;
}

export { Button, buttonVariants };
