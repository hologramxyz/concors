import * as React from "react";
import { cn } from "cn";
import { Tooltip as TooltipPrimitive } from "radix-ui";

/**
 * Whether Tab is down, the only key that moves focus to a control on purpose. Menus and dialogs
 * hand focus back when they close, on a click or a key alike, and that is no reason to explain the
 * control. It is cleared on release, so focus moved later by the app does not count either.
 */
let tabbing = false;
if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (event) => {
      tabbing = event.key === "Tab";
    },
    true,
  );
  window.addEventListener("keyup", () => (tabbing = false), true);
  window.addEventListener("blur", () => (tabbing = false));
}

function TooltipProvider({
  delayDuration = 0,
  // A tooltip that waits for the pointer to reach it holds the next control's back until the
  // pointer has crossed the gap, so moving along a row kept showing the first one.
  disableHoverableContent = true,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      disableHoverableContent={disableHoverableContent}
      {...props}
    />
  );
}

function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />;
}

function TooltipTrigger({
  onFocus,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={(event) => {
        onFocus?.(event);
        // Radix opens on any focus unless the event is marked as handled.
        if (!tabbing) event.preventDefault();
      }}
      {...props}
    />
  );
}

function TooltipContent({
  className,
  sideOffset = 5,
  collisionPadding = 8,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "z-50 inline-flex w-fit max-w-[320px] origin-(--radix-tooltip-content-transform-origin) items-center gap-1.5 rounded-ds-sm ds-glass px-3 py-1.5 text-xs text-fg-primary duration-(--ds-motion-duration-menu-in) has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 motion-reduce:animate-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-98 data-closed:animate-out data-closed:duration-(--ds-motion-duration-menu-out) data-closed:fade-out-0 data-closed:zoom-out-98",
          className,
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
