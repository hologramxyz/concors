import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

/**
 * A count: the Needs-you count is a yellow pill with ink text (attention), in both themes; a
 * neutral count is a faint pill in the secondary text colour. Read as a number by assistive tech,
 * with `label` saying what it counts when the surrounding text does not.
 */
const countVariants = cva(
  "inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-ds-pill px-1.5 text-xs font-medium tabular-nums",
  {
    variants: {
      tone: {
        "needs-you": "bg-needs-you text-on-needs-you",
        neutral: "bg-fill-active text-fg-secondary",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

function CountMark({
  count,
  label,
  tone,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> &
  VariantProps<typeof countVariants> & { count: number; label?: string }) {
  return (
    <span
      data-slot="count-mark"
      data-tone={tone ?? "neutral"}
      aria-label={label ? `${count} ${label}` : undefined}
      className={cn(countVariants({ tone }), className)}
      {...props}
    >
      {count}
    </span>
  );
}

export { CountMark, countVariants };
