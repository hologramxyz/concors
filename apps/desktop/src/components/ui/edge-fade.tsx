import * as React from "react";
import { cn } from "cn";

/** The two lengths, as `--ds-size-edge-fade-*` (design-system/tokens.ts). */
export const EDGE_FADE = { small: 32, large: 48 } as const;

type Edge = "start" | "end";

/**
 * The one way a scroll area fades at an edge: its content goes from fully visible to nothing over
 * the last 32 (`small`: lists, menus, popovers, sidebars) or 48 (`large`: conversations), along one
 * eased curve, with a progressive blur (1, 2, 4, 8px) on top that grows toward the edge
 * (styles.css: .ds-edge-fade). With reduced transparency or motion only the fade stays.
 *
 * It wraps the scroller, which is its child, and fades an edge only while there is content past it.
 * Near either end of the scroll the fade shortens with what is left, so the first and last item are
 * always clear. `axis="x"` fades the left and right edges instead. Something that floats over an end
 * sets `--edge-inset-start` or `--edge-inset-end` on a parent: the content is gone from there on, and
 * the fade comes before it. What sticks to the top inside uses `--edge-clear-start` as its `top`, to
 * rest below the fade. `cover` lays the page's surface over the edge instead of fading the
 * content, for content floating over a page that must not show the page through it.
 */
export function EdgeFade({
  scroller,
  size = "small",
  axis = "y",
  edges = "both",
  cover = false,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  scroller: React.RefObject<HTMLElement | null>;
  size?: keyof typeof EDGE_FADE;
  axis?: "x" | "y";
  edges?: "both" | Edge;
  cover?: boolean;
}) {
  const root = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const [box, list] = [root.current, scroller.current];
    if (!box || !list) return;
    const horizontal = axis === "x";
    // The list's own padding past the content, and whatever floats there: blank, so the fade can
    // be over it. Read when a size changes, not on every scroll.
    let blank = { start: 0, end: 0 };
    const shown = { start: -1, end: -1 };
    let clear = 0;
    const set = (edge: Edge, length: number) => {
      if (shown[edge] === length) return;
      shown[edge] = length;
      box.style.setProperty(`--edge-${edge}`, `${length}px`);
      if (edge === "start" && !horizontal)
        list.style.setProperty("--edge-clear-start", `${clear + length}px`);
      box.dataset[edge === "start" ? "fadeStart" : "fadeEnd"] = String(length > 0);
      const blur = box.querySelector<HTMLElement>(`:scope > [data-edge-blur="${edge}"]`);
      blur?.style.setProperty("--edge-length", `${length}px`);
    };
    // A right-to-left scroller rests at its right end, where `scrollLeft` is 0, and goes negative.
    let rtl = false;
    const update = () => {
      const range = horizontal
        ? list.scrollWidth - list.clientWidth
        : list.scrollHeight - list.clientHeight;
      const at = horizontal ? list.scrollLeft : list.scrollTop;
      const past = horizontal && rtl ? range + at : at;
      const left = range - past;
      const length = (edge: Edge, hidden: number) =>
        (edges === "both" || edges === edge) && hidden > 1
          ? Math.min(EDGE_FADE[size], Math.round(hidden + blank[edge]))
          : 0;
      set("start", length("start", past));
      set("end", length("end", left));
    };
    const measure = () => {
      const [own, around] = [getComputedStyle(list), getComputedStyle(box)];
      rtl = own.direction === "rtl";
      const inset = (edge: Edge) =>
        parseFloat(around.getPropertyValue(`--edge-inset-${edge}`)) || 0;
      const [start, end] = horizontal
        ? [own.paddingLeft, own.paddingRight]
        : [own.paddingTop, own.paddingBottom];
      blank = {
        start: Math.max(0, parseFloat(start) - inset("start")),
        end: Math.max(0, parseFloat(end) - inset("end")),
      };
      // A sticky `top` counts from inside the scroller's padding, so that much is there already.
      clear = inset("start") - parseFloat(start);
      shown.start = -1;
      update();
    };
    const resized = new ResizeObserver(measure);
    const watch = () => {
      resized.disconnect();
      // Its content too: a message arriving moves the end without resizing the list.
      for (const element of [list, ...list.children]) resized.observe(element);
    };
    const changed = new MutationObserver(watch);
    changed.observe(list, { childList: true });
    watch();
    measure();
    list.addEventListener("scroll", update, { passive: true });
    return () => {
      resized.disconnect();
      changed.disconnect();
      list.removeEventListener("scroll", update);
    };
  }, [scroller, size, axis, edges]);
  return (
    <div
      ref={root}
      data-edge-fade={size}
      data-axis={axis}
      data-cover={cover || undefined}
      className={cn(
        "ds-edge-fade relative flex min-h-0 min-w-0",
        axis === "y" && "flex-col",
        className,
      )}
      {...props}
    >
      {children}
      {(["start", "end"] as const).map(
        (edge) =>
          (edges === "both" || edges === edge) && (
            <div key={edge} aria-hidden="true" data-edge-blur={edge}>
              <span />
              <span />
              <span />
              <span />
            </div>
          ),
      )}
    </div>
  );
}
