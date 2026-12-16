import * as React from "react";
import { X } from "lucide-react";
import { cn } from "cn";

import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "./button";
import { EDGE_FADE, EdgeFade } from "./edge-fade";
import { Reveal } from "./reveal";

/**
 * A notice at the foot of a sidebar: glass over the end of its list, which shows through it blurred,
 * with the floating shadow, radius 16 and 12 inside. Its edge is one hairline, the same all round: on
 * the dark sidebar the shadow alone does not draw its sides.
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
      className={cn(
        "relative rounded-ds-lg ds-glass p-ds-3 [--ds-glass-edge:inset_0_0_0_1px_var(--ds-border-subtle)]",
        className,
      )}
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

/** Where a card comes and goes in the stack: it opens its room, the 8 above it with it. */
function SidebarCardPlace({ show, children }: { show: boolean; children: React.ReactNode }) {
  return (
    <Reveal show={show} glass>
      <div className="pointer-events-auto pt-ds-2">{children}</div>
    </Reveal>
  );
}

/**
 * A sidebar's list, with its cards floating over its foot. Its rows go on under all of them, dimmed and
 * blurred by the glass (styles.css), and fade at the list's own end, under the foot of the last
 * (EdgeFade). The last row ends 8 above the cards, clear of them. It scrolls by wheel (over the cards
 * too), trackpad and keyboard, with no scroll bar.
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
    const set = (name: string, value: string) => {
      if (box.style.getPropertyValue(name) !== value) box.style.setProperty(name, value);
    };
    const measure = () => {
      // Each card brings the 8 above it, so a card opening or closing moves all of this with it.
      const height = foot.getBoundingClientRect().height;
      set("--edge-cover", `${Math.max(0, height - 8)}px`);
      // The list is clear in the gaps between the cards: it is seen through glass or not at all there.
      const bottom = box.getBoundingClientRect().bottom;
      const shown = [...foot.querySelectorAll('[data-slot="sidebar-card"]')]
        .map((card) => card.getBoundingClientRect())
        .reverse();
      const stops = shown.slice(1).flatMap((card, index) => {
        // And a pixel behind each edge, so none shows round it.
        const from = bottom - (shown[index]?.top ?? bottom) - 1;
        const to = bottom - card.bottom + 1;
        return to > from ? [`#000 ${from}px`, `#0000 ${from}px ${to}px`, `#000 ${to}px`] : [];
      });
      set("--edge-gaps", `linear-gradient(to top, ${["#000 0", ...stops, "#000"].join(", ")})`);
      // The space after the last row: 8 to the cards, or 12 to the list's end.
      set("--sidebar-space", `${Math.max(12, height)}px`);
      lead();
    };
    const lead = () => {
      const over = foot.offsetHeight > 0;
      // Rows dim over the 32 above the cards, shorter as the list's end comes up, where the last row
      // is 8 above them and clear.
      const left = list.scrollHeight - list.clientHeight - list.scrollTop;
      set("--edge-lead", over ? `${Math.min(EDGE_FADE.small, Math.max(0, left) + 8)}px` : "0px");
      // The selected row, solid ink in light, dims more than the rest as it goes under them.
      const row = over && list.querySelector(".ds-row-selected")?.getBoundingClientRect();
      const under = row ? (row.bottom - foot.getBoundingClientRect().top - 8) / row.height : 0;
      set("--selected-under", String(Math.round(Math.min(1, Math.max(0, under)) * 100) / 100));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [foot, list, ...list.children]) observer.observe(element);
    list.addEventListener("scroll", lead, { passive: true });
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
      list.removeEventListener("scroll", lead);
      foot.removeEventListener("wheel", wheel);
    };
  }, []);
  return (
    <div ref={root} className="relative flex min-h-0 flex-1 flex-col">
      <EdgeFade scroller={scroller} className="flex-1 bg-sidebar">
        <div
          ref={scroller}
          data-sidebar-list=""
          className="min-h-0 flex-1 [scrollbar-width:none] overflow-x-hidden overflow-y-auto px-2 [&::-webkit-scrollbar]:hidden"
        >
          <div className={className}>{children}</div>
        </div>
      </EdgeFade>
      <div
        ref={stack}
        data-sidebar-cards=""
        className="pointer-events-none absolute inset-x-2 bottom-0 z-20 flex flex-col"
      >
        {cards}
      </div>
    </div>
  );
}

export { SidebarCard, SidebarCardPlace, SidebarList };
