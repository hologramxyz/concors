import { useLayoutEffect, type RefObject } from "react";

/**
 * Keeps a message's hover toolbar off the words. Its own place (its classes) is above the message's
 * top-right corner, in the gap between messages. Where that would leave the top of the scroll area,
 * or cover the end of the line above (messages of one group are only 2 apart), it drops inside the
 * message's top-right corner. If there are words there too, it takes the gap under the message. Only
 * when none of those is clear and in view does it stay where the message's top is, or where the
 * scroll area's is, and then never over the author's name.
 * Read when the message is hovered, focused or long-pressed, and as it scrolls under the pointer.
 */
export function useToolbarPlace(toolbar: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = toolbar.current;
    const message = element?.closest<HTMLElement>("article");
    if (!element || !message) return;
    const place = () => {
      element.style.translate = "";
      const { left, right, top: above, height } = element.getBoundingClientRect();
      const box = (element.closest("[data-message-box]") ?? message).getBoundingClientRect();
      const inside = box.top;
      // As far over the message's foot as it is over its top.
      const below = box.bottom - (above + height - box.top);
      const { top: least, bottom: most } = visible(message);
      const covers = (lines: DOMRect[], top: number) =>
        lines.some(
          (line) =>
            line.right > left &&
            line.left < right &&
            // A line's box is a pixel taller than its letters.
            line.bottom - 1 > top &&
            line.top + 1 < top + height,
        );
      const words = [message.previousElementSibling, message, message.nextElementSibling].flatMap(
        (part) => (part ? wordsOf(part) : []),
      );
      const clear = [above, inside, below].find(
        (top) => top >= least && top + height <= most && !covers(words, top),
      );
      let top = clear ?? (above >= least ? above : Math.max(inside, least));
      const name = [...message.querySelectorAll("[data-message-author]")].map((part) =>
        part.getBoundingClientRect(),
      );
      if (covers(name, top)) top = Math.max(...name.map((line) => line.bottom));
      if (top !== above) element.style.translate = `0 ${top - above}px`;
    };
    const scrolled = () => {
      if (message.matches(":hover, :focus-within, [data-toolbar-open]")) place();
    };
    // Its long press sets this (BubbleArticle), with no pointer over it.
    const opened = new MutationObserver(place);
    opened.observe(message, { attributes: true, attributeFilter: ["data-toolbar-open"] });
    message.addEventListener("pointerenter", place);
    message.addEventListener("focusin", place);
    document.addEventListener("scroll", scrolled, { capture: true, passive: true });
    return () => {
      opened.disconnect();
      message.removeEventListener("pointerenter", place);
      message.removeEventListener("focusin", place);
      document.removeEventListener("scroll", scrolled, { capture: true });
    };
  }, [toolbar]);
}

/** Where what scrolls is all there: the scroll area without its fades (EdgeFade). */
function visible(message: HTMLElement) {
  const fade = message.closest(".ds-edge-fade");
  if (!fade) return { top: 0, bottom: innerHeight };
  const style = getComputedStyle(fade);
  const faded = (edge: "start" | "end") =>
    [`--edge-inset-${edge}`, `--edge-${edge}`].reduce(
      (sum, name) => sum + (Number.parseFloat(style.getPropertyValue(name)) || 0),
      0,
    );
  const { top, bottom } = fade.getBoundingClientRect();
  return { top: top + faded("start"), bottom: bottom - faded("end") };
}

/** A box for each line of text in `part`, toolbars aside. */
function wordsOf(part: Element) {
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lines: DOMRect[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!text.textContent?.trim()) continue;
    if (text.parentElement?.closest("[data-message-toolbar]")) continue;
    range.selectNodeContents(text);
    lines.push(...range.getClientRects());
  }
  return lines;
}
