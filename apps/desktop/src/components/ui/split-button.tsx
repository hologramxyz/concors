import type { ComponentProps } from "react";
import { cn } from "cn";

import { Button } from "./button";

/**
 * A split button: an action and its menu that share one height and read as one pill, the inner
 * corners square where the halves meet. Both halves are outline buttons; the menu half is the
 * small control's width with a chevron.
 */
function SplitButton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="split-button"
      className={cn("flex shrink-0 items-stretch", className)}
      {...props}
    />
  );
}

function SplitButtonAction({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button variant="outline" className={cn("rounded-r-none", className)} {...props} />;
}

function SplitButtonMenu({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="outline"
      size="icon"
      className={cn("-ml-px h-auto w-(--ds-size-control-sm) rounded-l-none", className)}
      {...props}
    />
  );
}

export { SplitButton, SplitButtonAction, SplitButtonMenu };
