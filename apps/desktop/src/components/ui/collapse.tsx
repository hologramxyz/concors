import { useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from "react";
import { contentOpacity, duration, leaveCurve, move, moveCurve } from "@/lib/motion";

/**
 * A panel that opens and shuts as one (docs/design-system/motion.md): its space, its content and
 * everything below move together. The content sits on the panel's moving lower edge and fades in
 * once there is room for it; it is hidden from focus and screen readers once shut. Reversed halfway
 * it carries on from where it is. Reduced motion makes it instant.
 *
 * Every frame moves the content by whole device pixels, so its icons and words, which WebKit rounds
 * to pixels separately, sit exactly as they do at rest. It mounts on first opening, so a shut panel
 * costs nothing.
 */
export function Collapse({
  open,
  appear = false,
  keep = false,
  glass = false,
  onClosed,
  as: Panel = "div",
  className = "",
  children,
  ...props
}: Omit<HTMLAttributes<HTMLElement>, "className" | "children" | "style"> & {
  open: boolean;
  /** Opens as it arrives, rather than starting at its full height. */
  appear?: boolean;
  /** Mounts what is in it even while it has never been open, for a list others read. */
  keep?: boolean;
  /**
   * What is in it is glass, floating: nothing cuts off its shadow while it moves, and it fades
   * itself, since glass in something faded has nothing behind it to blur.
   */
  glass?: boolean;
  /** Called once it has shut. */
  onClosed?: () => void;
  /** In a list, its item; in a button, a span. */
  as?: "div" | "li" | "span";
  className?: string;
  children: ReactNode;
}) {
  const [initiallyOpen] = useState(open && !appear);
  const [seen, setSeen] = useState(open || keep);
  if (open && !seen) setSeen(true);
  const panel = useRef<HTMLElement | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const Content = Panel === "span" ? "span" : "div";
  const closed = useRef(onClosed);
  useLayoutEffect(() => {
    closed.current = onClosed;
  });
  useLayoutEffect(() => {
    const element = panel.current;
    const inner = content.current;
    if (!element || !inner) return;
    const from = element.getBoundingClientRect().height;
    const card = glass ? inner.querySelector<HTMLElement>(".ds-glass") : null;
    const faded = card ?? inner;
    const visible = Number(faded.style.opacity || (from > 0 ? 1 : 0));
    // While it moves, the content keeps its full height: it slides rather than squeezes.
    inner.style.flexShrink = "0";
    // On its way out nothing in it takes another press.
    element.inert = !open;
    if (open) delete element.dataset.collapsed;
    else element.dataset.collapsed = "true";
    const finish = () => {
      // Open, it follows its content again (a row opening inside it, a stream growing).
      element.style.height = open ? "" : "0px";
      delete element.dataset.moving;
      inner.style.flexShrink = "";
      faded.style.opacity = "";
      if (!open) closed.current?.();
    };
    const height = () => inner.getBoundingClientRect().height;
    if (Math.abs((open ? height() : 0) - from) < 0.5) {
      finish();
      return;
    }
    const pixel = 1 / devicePixelRatio;
    element.dataset.moving = "";
    return move(
      duration("base", !open),
      (progress, time) => {
        const full = height();
        const to = open ? full : 0;
        // How far the content sits above its resting place, in whole device pixels.
        const lift = Math.round((full - from - (to - from) * progress) / pixel) * pixel;
        element.style.height = `${Math.max(0, full - lift)}px`;
        // Glass floats in its place, so it has no room to wait for: it comes in over the whole of it.
        faded.style.opacity = String(
          glass && open
            ? Math.max(0.01, visible + (1 - visible) * time)
            : contentOpacity(open, time, visible),
        );
      },
      finish,
      open ? moveCurve : leaveCurve,
    );
  }, [open, seen, glass]);
  if (!seen) return null;
  return (
    // A restored disclosure starts at full height so chat can measure its anchor on mount.
    // The effect owns height and visibility after that first render.
    <Panel
      {...props}
      ref={(element: HTMLElement | null) => {
        panel.current = element;
      }}
      data-collapsed={initiallyOpen ? undefined : "true"}
      data-collapse-panel={glass ? "glass" : ""}
      style={initiallyOpen ? undefined : { height: 0 }}
      className={`flex min-w-0 flex-col justify-end ${className}`}
    >
      <Content ref={content} className="flex min-h-0 flex-col">
        {children}
      </Content>
    </Panel>
  );
}
