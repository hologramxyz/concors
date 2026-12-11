import * as React from "react";
import { cn } from "cn";
import { Tabs as TabsPrimitive } from "radix-ui";

/**
 * Tabs with one indicator that slides to the active tab (Radix Tabs underneath: roving focus,
 * arrow keys, the tab/tabpanel roles). The indicator is a 2px bar in the text colour under the
 * active label; it slides on the design system's timing and jumps under reduced motion.
 */
function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("flex flex-col gap-ds-3", className)}
      {...props}
    />
  );
}

function TabsList({
  className,
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  const list = React.useRef<HTMLDivElement>(null);
  const [indicator, setIndicator] = React.useState<{ left: number; width: number } | null>(null);
  React.useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const place = () => {
      const active = node.querySelector<HTMLElement>('[role="tab"][data-state="active"]');
      setIndicator(active ? { left: active.offsetLeft, width: active.offsetWidth } : null);
    };
    place();
    const observer = new MutationObserver(place);
    observer.observe(node, { subtree: true, attributeFilter: ["data-state"] });
    const resize = new ResizeObserver(place);
    resize.observe(node);
    return () => {
      observer.disconnect();
      resize.disconnect();
    };
  }, []);
  return (
    <TabsPrimitive.List
      ref={list}
      data-slot="tabs-list"
      className={cn("relative inline-flex items-center gap-ds-4", className)}
      {...props}
    >
      {children}
      {indicator && (
        <span
          aria-hidden="true"
          data-slot="tabs-indicator"
          className="absolute bottom-0 h-0.5 rounded-ds-pill bg-fg-primary transition-[left,width] duration-(--ds-motion-duration-enter) ease-ds-standard motion-reduce:transition-none"
          style={{ left: indicator.left, width: indicator.width }}
        />
      )}
    </TabsPrimitive.List>
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-ds-sm text-[length:var(--text-ui)] font-medium text-fg-secondary transition-colors duration-(--ds-motion-duration-hover) outline-none hover:text-fg-primary focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50 data-[state=active]:text-fg-primary pointer-coarse:min-h-(--ds-size-touch)",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("outline-none focus-visible:ring-2 focus-visible:ring-focus", className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
