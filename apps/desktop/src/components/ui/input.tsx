import * as React from "react";
import { cn } from "cn";

import { fieldClass, fieldSize, type FieldSize } from "./field";

/**
 * A text field on the button scale: md 28 (the default), lg 32, and the one large field, xl 40 with
 * the 16px text, matching the Button's sizes. Phones keep their 44px floor for xl (mobile.css).
 */
function Input({
  className,
  type,
  size = "md",
  ...props
}: Omit<React.ComponentProps<"input">, "size"> & {
  size?: FieldSize | "default" | undefined;
}) {
  const scale = size === "default" ? "md" : size;
  return (
    <input
      type={type}
      data-slot="input"
      data-size={scale === "md" ? undefined : scale}
      className={cn(
        fieldClass,
        "w-full py-(--ds-space-1) file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
        fieldSize[scale],
        className,
      )}
      {...props}
    />
  );
}

export { Input };
