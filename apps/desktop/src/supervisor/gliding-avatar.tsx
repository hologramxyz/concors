import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BotAvatar } from "./bot-avatar";
import { MOVE, type Glide } from "./glide-motion";

/** The Supervisor's character as it stands over its chat, which every glide passes through. */
const RESTING = "[data-bot-header] [data-bot-mark] .supervisor-character";

/**
 * The avatar in flight: drawn at the larger size, so it stays sharp, and scaled on the way. Where
 * the Supervisor is drawn as its character, a still picture of it as it stands (copied from its
 * canvases), so no frame of the glide waits for a new character to draw; else its flat avatar.
 */
export function GlidingAvatar({ from, to }: Glide) {
  const base = from.width >= to.width ? from : to;
  const picture = useRef<HTMLCanvasElement>(null);
  const flat = useRef<SVGSVGElement>(null);
  const [source] = useState(() => document.querySelector<HTMLElement>(RESTING));
  useLayoutEffect(() => {
    const target = picture.current ?? flat.current;
    if (picture.current && source) {
      const scale = devicePixelRatio || 1;
      picture.current.width = Math.round(base.width * scale);
      picture.current.height = Math.round(base.height * scale);
      const context = picture.current.getContext("2d");
      const root = source.getBoundingClientRect();
      const ratio = root.width ? base.width / root.width : 1;
      for (const canvas of source.querySelectorAll("canvas")) {
        const box = canvas.getBoundingClientRect();
        if (!canvas.width || !box.width) continue;
        context?.drawImage(
          canvas,
          (box.left - root.left) * ratio * scale,
          (box.top - root.top) * ratio * scale,
          box.width * ratio * scale,
          box.height * ratio * scale,
        );
      }
    }
    const place = (box: DOMRect) =>
      `translate(${box.left - base.left}px, ${box.top - base.top}px) scale(${box.width / base.width})`;
    target?.animate([{ transform: place(from) }, { transform: place(to) }], {
      ...MOVE,
      fill: "forwards",
    });
  }, [base, from, to, source]);
  const style = { left: base.left, top: base.top, width: base.width, height: base.height };
  return createPortal(
    source ? (
      <canvas
        ref={picture}
        data-kanban-glide=""
        data-glide-character=""
        aria-hidden="true"
        className="pointer-events-none fixed z-50 origin-top-left"
        style={style}
      />
    ) : (
      <BotAvatar
        ref={flat}
        shape="supervisor"
        animate
        data-kanban-glide=""
        aria-hidden="true"
        className="pointer-events-none fixed z-50 origin-top-left text-foreground"
        style={style}
      />
    ),
    document.body,
  );
}
