import { useEffect, useState, type RefObject } from "react";

/**
 * Whether content sits under a scroll area's top and bottom edges, for the edge blur. Updates on
 * scroll (passive) and when the area or its content resizes, and sets state only when an edge
 * changes, so a long chat scrolling repaints nothing else.
 */
export function useScrollEdges(scroller: RefObject<HTMLElement | null>) {
  const [edges, setEdges] = useState({ top: false, bottom: false });
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const update = () => {
      const top = element.scrollTop > 1;
      const bottom = element.scrollTop + element.clientHeight < element.scrollHeight - 1;
      setEdges((current) =>
        current.top === top && current.bottom === bottom ? current : { top, bottom },
      );
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    // Its content too: a message arriving moves the bottom edge without resizing the area.
    for (const child of element.children) observer.observe(child);
    return () => {
      element.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [scroller]);
  return edges;
}
