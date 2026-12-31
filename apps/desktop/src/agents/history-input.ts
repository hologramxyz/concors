import { useRef, type KeyboardEvent, type TouchEvent, type WheelEvent } from "react";

export type HistoryEdge = "earlier" | "newer";

export function atHistoryEdge(list: HTMLElement, edge: HistoryEdge) {
  return edge === "earlier"
    ? list.scrollTop <= 1
    : list.scrollHeight - list.clientHeight - list.scrollTop <= 1;
}

/** A short or folded page can leave no scroll range. Listen for the next gesture even
 * when the browser can't move the viewport and therefore won't fire a scroll event. */
export function useHistoryInput(onMove: (list: HTMLElement, edge: HistoryEdge) => void) {
  const finger = useRef<number | undefined>(undefined);
  function move(list: HTMLElement, target: EventTarget, delta: number) {
    if (!delta || !list.clientHeight) return;
    const edge = delta < 0 ? "earlier" : "newer";
    // Scrolling a code block or a tool result should not page the enclosing chat.
    for (
      let node = target as HTMLElement | null;
      node && node !== list;
      node = node.parentElement
    ) {
      if (
        node.scrollHeight > node.clientHeight &&
        !atHistoryEdge(node, edge) &&
        /auto|scroll/.test(getComputedStyle(node).overflowY)
      )
        return;
    }
    onMove(list, edge);
  }
  return {
    onWheel(event: WheelEvent<HTMLElement>) {
      if (!event.ctrlKey && !event.defaultPrevented)
        move(event.currentTarget, event.target, event.deltaY);
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      if (
        event.defaultPrevented ||
        (event.target as Element).closest("input,textarea,select,[contenteditable]")
      )
        return;
      if (["ArrowUp", "PageUp", "Home"].includes(event.key))
        move(event.currentTarget, event.target, -1);
      if (["ArrowDown", "PageDown", "End"].includes(event.key))
        move(event.currentTarget, event.target, 1);
      if (event.key === " " && event.target === event.currentTarget)
        move(event.currentTarget, event.target, event.shiftKey ? -1 : 1);
    },
    onTouchStart(event: TouchEvent<HTMLElement>) {
      finger.current = event.touches.length === 1 ? event.touches[0]?.clientY : undefined;
    },
    onTouchMove(event: TouchEvent<HTMLElement>) {
      const y = event.touches[0]?.clientY;
      if (event.touches.length !== 1 || y === undefined || finger.current === undefined) return;
      const delta = finger.current - y;
      if (Math.abs(delta) < 4) return;
      finger.current = y;
      if (!event.defaultPrevented) move(event.currentTarget, event.target, delta);
    },
  };
}
