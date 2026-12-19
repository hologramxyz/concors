import { useLayoutEffect, type RefObject } from "react";

/**
 * Where the full EmptyState sits: the same place on every page, whatever else the page shows.
 *
 * A panel names itself with `data-content-panel`: the window's content panel, a phone page, or with
 * the value `body` a dialog's own body. The state is placed against that panel's edges and never in
 * the space left under a search field or a notice. Those keep their place at the top; only when one
 * would overlap the state does it move down, and only past it.
 */

/** The least room between what is above it and its icon: `space.4`. */
const GAP = 16;

/**
 * The room to leave above the state. `height` is the block that is centred, `above` how far down the
 * panel it would start with no room left.
 */
export function roomAbove(panel: number, height: number, above: number): number {
  const centred = Math.max(0, Math.round((panel - height) / 2)) - above;
  return above > 0 ? Math.max(GAP, centred) : Math.max(0, centred);
}

/** Every element whose size can move the state: the panel, what holds it, and what is above it. */
function movers(element: HTMLElement, panel: HTMLElement): Element[] {
  const found: Element[] = [element];
  for (let at: HTMLElement | null = element; at && at !== panel; at = at.parentElement) {
    for (let above = at.previousElementSibling; above; above = above.previousElementSibling)
      found.push(above);
    if (at.parentElement) found.push(at.parentElement);
  }
  return found;
}

export function useEmptyPosition(ref: RefObject<HTMLElement | null>) {
  // After every render: what is above it belongs to the page, which renders it again when that changes.
  useLayoutEffect(() => {
    const element = ref.current;
    const panel = element?.closest<HTMLElement>("[data-content-panel]");
    if (!element || !panel) return;
    const body = panel.dataset["contentPanel"] === "body";
    element.dataset["placed"] = body ? "body" : "page";
    const place = () => {
      const box = panel.getBoundingClientRect();
      if (!box.height) return;
      const style = getComputedStyle(panel);
      const [top, bottom] = [parseFloat(style.paddingTop), parseFloat(style.paddingBottom)];
      // A panel taller than the other pages' says by how much with its scroll padding (App.tsx), so
      // its state is at their height and not a few pixels lower.
      const extra = parseFloat(style.scrollPaddingBottom) || 0;
      const room = parseFloat(element.style.marginTop) || 0;
      let start = element.getBoundingClientRect().top - room - box.top - panel.clientTop - top;
      for (let at = element.parentElement; at; at = at === panel ? null : at.parentElement)
        start += at.scrollTop;
      // On a page every state has the height of a whole one, so its icon is at one height on all of
      // them, with or without a sentence and a button. A dialog centres just what it shows.
      const height = body ? element.offsetHeight : parseFloat(getComputedStyle(element).minHeight);
      const next = roomAbove(box.height - top - bottom - extra, height, start);
      if (Math.abs(next - room) >= 0.5 || !element.style.marginTop)
        element.style.marginTop = `${next}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    for (const mover of movers(element, panel)) observer.observe(mover);
    return () => observer.disconnect();
  });
}
