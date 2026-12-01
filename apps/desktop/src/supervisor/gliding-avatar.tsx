import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { BotAvatar } from "./bot-avatar";
import { MOVE, type Glide } from "./glide-motion";

/** The avatar in flight: drawn at the larger size, so it stays sharp, and scaled on the way. */
export function GlidingAvatar({ from, to }: Glide) {
  const base = from.width >= to.width ? from : to;
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const place = (box: DOMRect) =>
      `translate(${box.left - base.left}px, ${box.top - base.top}px) scale(${box.width / base.width})`;
    ref.current?.animate([{ transform: place(from) }, { transform: place(to) }], {
      ...MOVE,
      fill: "forwards",
    });
  }, [base, from, to]);
  return createPortal(
    <BotAvatar
      ref={ref}
      shape="supervisor"
      animate
      data-kanban-glide=""
      aria-hidden="true"
      className="pointer-events-none fixed z-50 origin-top-left text-foreground"
      style={{ left: base.left, top: base.top, width: base.width, height: base.height }}
    />,
    document.body,
  );
}
