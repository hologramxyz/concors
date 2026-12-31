import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Keeps a channel or a thread at its end while its width changes and its messages wrap again, as
 * the other opens or is resized, or the window is. `key` is what the list shows, or null for none.
 * Returns the width the list was last seen at: a scroll at another one is it wrapping, not the
 * person.
 */
export function useEndOnWrap(
  scroller: RefObject<HTMLElement | null>,
  nearEnd: RefObject<boolean>,
  key: string | null,
) {
  const wrapped = useRef<number | null>(null);
  useLayoutEffect(() => {
    const list = scroller.current;
    if (!list || key === null) return;
    wrapped.current = list.clientWidth;
    const resized = new ResizeObserver(() => {
      if (list.clientWidth === wrapped.current) return;
      wrapped.current = list.clientWidth;
      if (nearEnd.current) list.scrollTop = list.scrollHeight;
    });
    resized.observe(list);
    return () => {
      resized.disconnect();
      wrapped.current = null;
    };
  }, [scroller, nearEnd, key]);
  return wrapped;
}
