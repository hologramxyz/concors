import { createContext, useContext, type ComponentProps } from "react";
import { cn } from "cn";

import { Button } from "./button";

type Variant = "default" | "secondary";
type Size = "md" | "xl";
const SplitContext = createContext<{ variant: Variant; size: Size }>({
  variant: "secondary",
  size: "md",
});

// No edge where the halves meet: a button's own clear border would leave a gap in the fill. A press
// answers with the half's fill alone, since shrinking one half would pull the pill apart.
const half = "active:scale-100! focus-visible:z-10";

// A half that is off while the other works fades its label and keeps the fill, so the pill stays one
// shade. With both off the button has its usual disabled look.
const alone: Record<Variant, string> = {
  default:
    "group-has-[[data-split-menu]:enabled]/split:disabled:bg-action! group-has-[[data-split-menu]:enabled]/split:disabled:text-on-action/40!",
  secondary:
    "group-has-[[data-split-menu]:enabled]/split:disabled:text-fg-disabled! group-has-[[data-split-menu]:enabled]/split:disabled:opacity-100!",
};

const divider: Record<Variant, string> = {
  default: "before:bg-on-action/20",
  secondary: "before:bg-border-subtle",
};

/**
 * A split button: an action and its menu that share one height and one fill, and read as one pill.
 * A quiet 1px line in the button's own tone, short of the top and bottom, marks where they meet.
 * Hover and press answer on the half they are on.
 */
function SplitButton({
  variant = "secondary",
  size = "md",
  className,
  ...props
}: ComponentProps<"div"> & { variant?: Variant; size?: Size }) {
  return (
    <SplitContext value={{ variant, size }}>
      <div
        data-slot="split-button"
        className={cn("group/split flex shrink-0 items-stretch", className)}
        {...props}
      />
    </SplitContext>
  );
}

function SplitButtonAction({ className, ...props }: ComponentProps<typeof Button>) {
  const { variant, size } = useContext(SplitContext);
  return (
    <Button
      variant={variant}
      size={size}
      className={cn(half, "rounded-r-none border-r-0", alone[variant], className)}
      {...props}
    />
  );
}

function SplitButtonMenu({ className, ...props }: ComponentProps<typeof Button>) {
  const { variant, size } = useContext(SplitContext);
  return (
    <Button
      data-split-menu=""
      variant={variant}
      size="icon"
      className={cn(
        half,
        "relative h-auto rounded-l-none border-l-0 before:absolute before:inset-y-1/4 before:left-0 before:w-px",
        size === "xl" ? "w-(--ds-size-control-lg)" : "w-(--ds-size-control-sm)",
        divider[variant],
        className,
      )}
      {...props}
    />
  );
}

export { SplitButton, SplitButtonAction, SplitButtonMenu };
