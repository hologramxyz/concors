import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

/**
 * Surface and Card: one surface per card, with no filled box, strip or panel inside it. Depth
 * comes from tone (canvas, surface, raised, sunken), never from a border or a shadow; group what
 * is inside with spacing and SectionLabel. Floating layers use GlassSurface instead.
 */
const surfaceVariants = cva("text-fg-primary", {
  variants: {
    tone: {
      canvas: "bg-canvas",
      surface: "bg-surface",
      raised: "bg-surface-raised",
      sunken: "bg-surface-sunken",
    },
    radius: { none: "", md: "rounded-ds-md", lg: "rounded-ds-lg" },
    padding: { none: "", sm: "p-ds-2", md: "p-ds-3", lg: "p-ds-4" },
  },
  defaultVariants: { tone: "surface", radius: "lg", padding: "none" },
});

function Surface({
  className,
  tone,
  radius,
  padding,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof surfaceVariants>) {
  return (
    <div
      data-slot="surface"
      data-tone={tone ?? "surface"}
      className={cn(surfaceVariants({ tone, radius, padding }), className)}
      {...props}
    />
  );
}

/** A card: a raised surface with the large radius and 16px inside. */
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "flex flex-col gap-ds-2 rounded-ds-lg bg-surface-raised p-ds-4 text-fg-primary",
        className,
      )}
      {...props}
    />
  );
}

export { Card, Surface, surfaceVariants };
