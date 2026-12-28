import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import {
  isTabReorder,
  overlapsStrip,
  revealedScrollLeft,
  wheelScrollDelta,
} from "./tab-strip-scroll";
import { EdgeFade } from "@/components/ui/edge-fade";

function activeRange(content: HTMLElement) {
  // Layout offsets, not rects: an opening or sliding tab's transform says nothing about where it
  // comes to rest.
  const active = content.querySelector<HTMLElement>("[data-active-tab]");
  if (!active) return null;
  // A tab inside a positioned group, as on the phone, is measured from the group: add the group's.
  let left = active.offsetLeft;
  for (
    let parent = active.offsetParent;
    parent instanceof HTMLElement && parent !== content && content.contains(parent);
    parent = parent.offsetParent
  )
    left += parent.offsetLeft;
  return { left, right: left + active.offsetWidth };
}

/**
 * Nudges an active tab cut by the edge back in, and one that was `inView` until the tabs before it
 * grew or the strip shrank. One scrolled wholly away by hand is left there.
 */
function revealIfClipped(list: HTMLElement, content: HTMLElement, inView: boolean) {
  // Not a tab on its way out: the one that replaces it gets its own scroll, once it is gone.
  if (content.querySelector("[data-active-tab].tab-closing")) return;
  const range = activeRange(content);
  if (range && (inView || overlapsStrip(list, range)))
    list.scrollLeft = revealedScrollLeft(list, range);
}

/**
 * The part of the tab bar that scrolls, without a scrollbar: fades mark the edges with more tabs
 * past them, and it keeps the active tab in view, clear of the fades. Scrolled there by hand, the
 * active tab goes under a fade like any other. What sits around the strip, such as the new-tab
 * button, is the caller's.
 */
export function TabStrip({
  listRef,
  scopeId,
  activeId,
  order,
  dragSlot,
  dragRegion,
  children,
}: {
  listRef: RefObject<HTMLDivElement | null>;
  /** Moving to another workspace jumps straight to its active tab. */
  scopeId: string;
  activeId: string | undefined;
  /** Every tab's ID in strip order, comma-separated. */
  order: string;
  /** Where the active tab will land while it is being dragged. */
  dragSlot: { left: number; right: number } | null;
  dragRegion: boolean;
  children: ReactNode;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  // Whether the active tab was showing where the strip last came to rest. A resize that pushes it
  // out is not a scroll, so this still says where the person left it.
  const inView = useRef(true);

  useEffect(() => {
    const list = listRef.current;
    const content = contentRef.current;
    if (!list || !content) return;
    // A strip that was hidden (no width) missed every selection made meanwhile, so coming back it
    // goes to the active tab as a strip just mounted does, however far away that is. A turned
    // screen comes back through sizes it does not keep, so that holds until a finger scrolls it.
    let hidden = list.clientWidth === 0;
    let returning = false;
    let width = list.clientWidth;
    const onResize = () => {
      width = list.clientWidth;
      if (hidden && width > 0) returning = true;
      hidden = width === 0;
      const range = returning && !hidden ? activeRange(content) : null;
      if (range) {
        list.scrollLeft = revealedScrollLeft(list, range);
        inView.current = true;
      } else if (!hidden) revealIfClipped(list, content, inView.current);
    };
    const onScroll = () => {
      // The strip changing width moves its scroll before the resize is seen: a fold opening, a
      // turn. That is not the person scrolling, so it says nothing of where they left the tab.
      if (list.clientWidth !== width || hidden) return;
      const range = activeRange(content);
      inView.current = !range || overlapsStrip(list, range);
    };
    const onTouch = () => {
      returning = false;
    };
    // Not React's onWheel, which is passive and could not stop the page taking the same event.
    const onWheel = (event: WheelEvent) => {
      const delta = wheelScrollDelta(event, list.clientWidth);
      if (!delta || list.scrollWidth <= list.clientWidth) return;
      returning = false;
      event.preventDefault();
      list.scrollLeft += delta;
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(list);
    observer.observe(content);
    list.addEventListener("wheel", onWheel, { passive: false });
    list.addEventListener("pointerdown", onTouch);
    list.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("pointerdown", onTouch);
      list.removeEventListener("wheel", onWheel);
      list.removeEventListener("scroll", onScroll);
    };
  }, [listRef]);

  // A chat that titles itself or a rename can push the active tab's own close button out.
  useEffect(() => {
    const list = listRef.current;
    const content = contentRef.current;
    const active = content?.querySelector("[data-active-tab]");
    if (!list || !content || !active) return;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      revealIfClipped(list, content, inView.current);
    });
    observer.observe(active);
    return () => observer.disconnect();
  }, [activeId, listRef]);

  const shown = useRef<{ scopeId: string; activeId: string | undefined; order: string } | null>(
    null,
  );
  useLayoutEffect(() => {
    const list = listRef.current;
    const content = contentRef.current;
    const before = shown.current;
    shown.current = { scopeId, activeId, order };
    if (!list || !content) return;
    const range = activeRange(content);
    if (!range) return;
    if (!before || before.scopeId !== scopeId) {
      list.scrollLeft = revealedScrollLeft(list, range);
      inView.current = true;
    } else if (before.activeId !== activeId || isTabReorder(before.order, order)) {
      // On its way there, whatever the scroll says meanwhile.
      inView.current = true;
      list.scrollTo({
        left: revealedScrollLeft(list, range),
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    } else {
      // Tabs came or went. Someone closing tabs at the far end stays there.
      revealIfClipped(list, content, false);
    }
  }, [listRef, scopeId, activeId, order]);

  const dragLeft = dragSlot?.left;
  const dragRight = dragSlot?.right;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || dragLeft === undefined || dragRight === undefined) return;
    list.scrollLeft = revealedScrollLeft(list, { left: dragLeft, right: dragRight });
  }, [listRef, dragLeft, dragRight]);

  const region = dragRegion ? "true" : undefined;
  return (
    <EdgeFade scroller={listRef} axis="x" data-tauri-drag-region={region}>
      <div
        ref={listRef}
        className="tab-strip min-w-0 flex-auto overflow-x-auto"
        data-tauri-drag-region={region}
      >
        <div
          ref={contentRef}
          onAnimationEnd={(event) => {
            // If the browser skipped frames, an opening tab can land wholly past the edge.
            // Resize alone leaves a wholly hidden tab where it is, as if scrolled away by hand.
            if (event.animationName !== "tab-width") return;
            const tab = event.target;
            const list = listRef.current;
            if (
              !list ||
              !(tab instanceof HTMLElement) ||
              !tab.matches("[data-active-tab]:not(.tab-closing)")
            )
              return;
            const range = activeRange(event.currentTarget);
            if (range) list.scrollLeft = revealedScrollLeft(list, range);
          }}
          className="relative flex w-max items-center gap-1"
          data-tauri-drag-region={region}
        >
          {children}
        </div>
      </div>
    </EdgeFade>
  );
}
