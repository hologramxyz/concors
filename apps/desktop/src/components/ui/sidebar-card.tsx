import * as React from "react";
import { X } from "lucide-react";
import { cn } from "cn";

import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "./button";

/**
 * A notice at the foot of a sidebar: glass over the list, radius 16 and 12 inside, with no border.
 * The title is 14 medium, the text under it 12 secondary, then one small button, and the × is in
 * the top right corner of every card, centred on the title's first line.
 */
function SidebarCard({
  title,
  description,
  action,
  dismissLabel = "Dismiss",
  onDismiss,
  className,
  ...props
}: Omit<React.ComponentProps<"section">, "title" | "children"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** One button: `variant="outline" size="sm"`. */
  action?: React.ReactNode;
  dismissLabel?: string;
  onDismiss: () => void;
}) {
  return (
    <section
      data-slot="sidebar-card"
      className={cn("relative rounded-ds-lg ds-glass p-ds-3", className)}
      {...props}
    >
      <p className="pr-ds-6 text-[length:var(--ds-font-size-14)] leading-(--ds-font-leading-14) font-medium text-fg-primary">
        {title}
      </p>
      <SidebarTooltip place="above" content="Dismiss">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={dismissLabel}
          // 24 tall on the title's 20px line.
          className="absolute top-[10px] right-[10px] text-fg-secondary"
          onClick={onDismiss}
        >
          <X aria-hidden="true" />
        </Button>
      </SidebarTooltip>
      {description && (
        <p className="text-[length:var(--ds-font-size-12)] leading-(--ds-font-leading-12) text-fg-secondary">
          {description}
        </p>
      )}
      {action && <div className="mt-ds-2 flex">{action}</div>}
    </section>
  );
}

/**
 * A sidebar's list, with its cards floating over its foot: the rows scroll under the glass, and the
 * cards are the list's own last 8 + their height, so its last row always scrolls clear of them.
 * It scrolls by wheel, trackpad and keyboard, with no scroll bar.
 */
function SidebarList({
  cards,
  className,
  children,
}: {
  cards: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const stack = React.useRef<HTMLDivElement>(null);
  // A row brought into view (focused, selected) stops above the cards, not under them.
  React.useLayoutEffect(() => {
    const [list, foot] = [scroller.current, stack.current];
    if (!list || !foot) return;
    const measure = () => (list.style.scrollPaddingBottom = `${foot.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(foot);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={scroller}
      data-sidebar-list=""
      // Its end is rounded around the last card, so no row peeks out at the card's corners.
      className="flex min-h-0 flex-1 [scrollbar-width:none] flex-col overflow-x-hidden overflow-y-auto rounded-b-[calc(var(--ds-radius-lg)+var(--ds-space-3))] px-2 [&::-webkit-scrollbar]:hidden"
    >
      <div className={cn("shrink-0", className)}>{children}</div>
      <div
        ref={stack}
        data-sidebar-cards=""
        className="pointer-events-none sticky bottom-0 z-20 mt-auto flex shrink-0 flex-col gap-ds-2 pt-ds-2 *:pointer-events-auto empty:pt-ds-3"
      >
        {cards}
      </div>
    </div>
  );
}

export { SidebarCard, SidebarList };
