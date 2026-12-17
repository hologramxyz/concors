import { cn } from "cn";

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-ds-sm bg-fill-active px-1 font-sans text-xs font-medium text-fg-secondary select-none in-data-[slot=tooltip-content]:text-popover-foreground [&_svg:not([class*='size-'])]:size-ds-icon-xs",
        className,
      )}
      {...props}
    />
  );
}

export { Kbd };
