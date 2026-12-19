import * as React from "react";
import { cn } from "cn";

/** A placeholder in the shape of what is loading. Holds still under reduced motion. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-ds-md bg-fill-active motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton };
