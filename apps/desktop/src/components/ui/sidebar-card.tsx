import * as React from "react";
import { X } from "lucide-react";
import { cn } from "cn";

import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "./button";
import { ScrollEdgeBlur } from "./edge-blur";

/**
 * A notice at the foot of a sidebar: glass over the end of its list, radius 16 and 12 inside, with no border.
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

/** The fade above the cards, at its longest. */
const FADE = 24;

/**
 * A sidebar's list, with its cards floating over its foot. The rows fade out (and blur) over the 24
 * above the cards and are gone where those begin, so nothing shows through the glass; with no card
 * they fade at the list's own end. The list ends 8 above the cards, and the fade shortens as that
 * end comes up, so the last row is always clear of it. It scrolls by wheel (over the cards too),
 * trackpad and keyboard, with no scroll bar.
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
  const root = React.useRef<HTMLDivElement>(null);
  const scroller = React.useRef<HTMLDivElement>(null);
  const stack = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const [box, list, foot] = [root.current, scroller.current, stack.current];
    if (!box || !list || !foot) return;
    const measure = () => {
      const height = foot.offsetHeight;
      // The space after the last row: 8 to the cards, or 12 to the list's end.
      const space = height ? 8 : 12;
      const left = list.scrollHeight - list.clientHeight - list.scrollTop;
      box.style.setProperty("--sidebar-cards", `${height}px`);
      box.style.setProperty("--sidebar-space", `${height + space}px`);
      box.style.setProperty("--edge-blur-bottom", `${Math.min(FADE, space + Math.max(0, left))}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [foot, list, ...list.children]) observer.observe(element);
    list.addEventListener("scroll", measure, { passive: true });
    // The cards sit over the list, not in it, so it has to be told of a wheel over them.
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      list.scrollBy({
        top: event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1),
        behavior: "instant",
      });
    };
    foot.addEventListener("wheel", wheel, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", measure);
      foot.removeEventListener("wheel", wheel);
    };
  }, []);
  return (
    <div ref={root} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* The fade is over the blur too, which would otherwise spread a row past the fade's end. */}
      <div className="ds-sidebar-fade relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroller}
          data-sidebar-list=""
          className="min-h-0 flex-1 [scrollbar-width:none] overflow-x-hidden overflow-y-auto px-2 [&::-webkit-scrollbar]:hidden"
        >
          <div className={className}>{children}</div>
        </div>
        <ScrollEdgeBlur
          scroller={scroller}
          edges={["bottom"]}
          bottomClassName="bottom-(--sidebar-cards)"
        />
      </div>
      <div
        ref={stack}
        data-sidebar-cards=""
        className="absolute inset-x-2 bottom-0 z-20 flex flex-col gap-ds-2"
      >
        {cards}
      </div>
    </div>
  );
}

export { SidebarCard, SidebarList };
