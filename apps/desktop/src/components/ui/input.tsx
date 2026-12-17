import * as React from "react";
import { cn } from "cn";

/**
 * `xl` is the one large field: 40px tall with the 16px text size, matching the Button's `xl`.
 * Phones keep their 44px floor for it (mobile.css).
 */
function Input({
  className,
  type,
  size = "default",
  ...props
}: Omit<React.ComponentProps<"input">, "size"> & { size?: "default" | "xl" | undefined }) {
  return (
    <input
      type={type}
      data-slot="input"
      data-size={size === "xl" ? size : undefined}
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        size === "xl" && "h-[40px] px-[12px] md:text-base",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
