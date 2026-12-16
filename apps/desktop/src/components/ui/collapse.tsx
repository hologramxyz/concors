import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { contentOpacity, duration, move } from "@/lib/motion";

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
  onClosed,
  className = "",
  children,
}: {
  open: boolean;
  /** Opens as it arrives, rather than starting at its full height. */
  appear?: boolean;
  /** Called once it has shut. */
  onClosed?: () => void;
  className?: string;
  children: ReactNode;
}) {
  const [initiallyOpen] = useState(open && !appear);
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);
  const panel = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const closed = useRef(onClosed);
  useLayoutEffect(() => {
    closed.current = onClosed;
  });
  useLayoutEffect(() => {
    const element = panel.current;
    const inner = content.current;
    if (!element || !inner) return;
    const from = element.getBoundingClientRect().height;
    const visible = Number(inner.style.opacity || (from > 0 ? 1 : 0));
    // While it moves, the content keeps its full height: it slides rather than squeezes.
    inner.style.flexShrink = "0";
    if (open) delete element.dataset.collapsed;
    const finish = () => {
      // Open, it follows its content again (a row opening inside it, a stream growing).
      element.style.height = open ? "" : "0px";
      delete element.dataset.moving;
      if (!open) element.dataset.collapsed = "";
      inner.style.flexShrink = "";
      inner.style.opacity = "";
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
        inner.style.opacity = String(contentOpacity(open, time, visible));
      },
      finish,
    );
  }, [open, seen]);
  if (!seen) return null;
  return (
    // A restored disclosure starts at full height so chat can measure its anchor on mount.
    // The effect owns height and visibility after that first render.
    <div
      ref={panel}
      data-collapsed={initiallyOpen ? undefined : ""}
      data-collapse-panel=""
      style={initiallyOpen ? undefined : { height: 0 }}
      className={`flex min-w-0 flex-col justify-end data-collapsed:invisible data-collapsed:overflow-clip data-moving:overflow-clip ${className}`}
    >
      <div ref={content} className="flex min-h-0 flex-col">
        {children}
      </div>
    </div>
  );
}
