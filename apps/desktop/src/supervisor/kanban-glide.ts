import { createElement, useLayoutEffect, useRef, useState } from "react";
import { GlidingAvatar } from "./gliding-avatar";
import { MOVE, type Glide } from "./glide-motion";

/** The views cross-fade over the same time, on the plain curve fades use. */
const FADE = { duration: 240, easing: "ease" } as const;

/** The Supervisor's large avatar over its chat, and its small one beside its name over the Kanban. */
const CENTRE = "[data-bot-header] [data-bot-mark]";
const HEADER = "[data-bot-title] [data-bot-mark]";

const reducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const visibleBox = (selector: string): DOMRect | null => {
  const element = document.querySelector(selector);
  const box = element?.getBoundingClientRect();
  return box && box.width > 0 ? box : null;
};

/**
 * Switching the original Supervisor between Chat and Kanban: its large centred avatar glides up
 * and shrinks into the header beside its name, and back, blinking all the way, while the view
 * leaving fades out over the one arriving. With Reduce Motion on, the switch is instant.
 *
 * Returns the view leaving, which the page keeps on screen (and out of reach) while it fades, and
 * the gliding avatar to render.
 */
export function useKanbanGlide(kanban: boolean, enabled: boolean) {
  const [glide, setGlide] = useState<Glide | null>(null);
  const shown = useRef(kanban);
  // Where the avatar last stood in each view, so the one leaving can be read once it is hidden.
  const last = useRef<{ centre: DOMRect | null; header: DOMRect | null }>({
    centre: null,
    header: null,
  });
  // On a switch: from where the avatar last stood in the view leaving, to where it stands now.
  useLayoutEffect(() => {
    if (shown.current === kanban) return;
    shown.current = kanban;
    const from = kanban ? last.current.centre : last.current.header;
    const to = visibleBox(kanban ? HEADER : CENTRE);
    if (!enabled || reducedMotion() || !from || !to) return;
    setGlide({ from, to, leaving: kanban ? "chat" : "kanban" });
  }, [kanban, enabled]);
  // Every render, as the window or the page may have moved them: where each avatar stands while
  // it shows. A hidden one keeps where it last stood.
  useLayoutEffect(() => {
    last.current.centre = visibleBox(CENTRE) ?? last.current.centre;
    last.current.header = visibleBox(HEADER) ?? last.current.header;
  });
  // Hides both resting avatars while the gliding one stands in for them, and cross-fades the views.
  useLayoutEffect(() => {
    if (!glide) return;
    const resting = [
      ...document.querySelectorAll<HTMLElement | SVGElement>(`${CENTRE}, ${HEADER}`),
    ];
    for (const element of resting) element.style.visibility = "hidden";
    const outgoing = document.querySelector<HTMLElement>(`[data-glide-leaving]`);
    const incoming = document.querySelector<HTMLElement>(
      glide.leaving === "chat" ? "[data-board]" : "[data-supervisor-chat]",
    );
    const fades = [
      outgoing?.animate([{ opacity: 1 }, { opacity: 0 }], { ...FADE, fill: "forwards" }),
      incoming?.animate([{ opacity: 0 }, { opacity: 1 }], FADE),
    ];
    const done = setTimeout(() => setGlide(null), MOVE.duration);
    return () => {
      clearTimeout(done);
      for (const fade of fades) fade?.cancel();
      for (const element of resting) element.style.visibility = "";
    };
  }, [glide]);
  const avatar = glide && createElement(GlidingAvatar, { key: glide.leaving, ...glide });
  return { leaving: glide?.leaving ?? null, avatar };
}
