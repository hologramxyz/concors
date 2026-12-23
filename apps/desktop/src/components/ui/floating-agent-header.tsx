import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * The Agent header floating over the log's top, its avatar's top 12 below the panel's. The page's
 * header row is in the window's band on desktop. A phone has the row in the page, sharing the
 * avatar's band: there the avatar stays 12 from the top only when it and its name clear the row's
 * title side and its actions by 8; otherwise it sits 12 under the row. It tells its parent how much
 * room to leave (--agent-header-height, the log's top padding) and where the last pill ends
 * (--edge-inset-start), so a message scrolling up fades out below the pill (EdgeFade) and never
 * shows behind it. Only the avatar and the pills take the pointer. `band` is false while something (search) sits between the
 * row and the log: then it is simply 12 below the log's top.
 */
export function FloatingAgentHeader({
  band = true,
  children,
}: {
  band?: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const row = band
      ? parent
          .closest("[data-team-conversation]")
          ?.querySelector<HTMLElement>(":scope > div > header")
      : null;
    const fits = () => {
      if (!row) return true;
      const parts = [...element.querySelectorAll<HTMLElement>("[data-agent-header] > *")].map(
        (part) => part.getBoundingClientRect(),
      );
      if (!parts.length) return true;
      const left = Math.min(...parts.map((part) => part.left));
      const right = Math.max(...parts.map((part) => part.right));
      const actions = row.querySelector<HTMLElement>(':scope > [data-tauri-drag-region="false"]');
      const end = actions?.getBoundingClientRect().left ?? row.getBoundingClientRect().right;
      // Where the row's own content (the title side: leading controls and the detail) ends.
      let start = row.getBoundingClientRect().left;
      for (const child of row.children) {
        if (child === actions) break;
        if (!(child instanceof HTMLElement) || getComputedStyle(child).position === "absolute")
          continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        const text = range.getBoundingClientRect();
        const box = child.getBoundingClientRect();
        if (text.width > 0) start = Math.max(start, Math.min(text.right, box.right));
      }
      const room = 8;
      return left >= start + room && right <= end - room;
    };
    const measure = () => {
      const below = !fits();
      if (below) element.dataset.belowRow = "";
      else delete element.dataset.belowRow;
      element.style.top = below ? "calc(var(--spacing-ds-header) + 12px)" : "12px";
      const bottom = element.getBoundingClientRect().bottom - parent.getBoundingClientRect().top;
      parent.style.setProperty("--agent-header-height", `${bottom}px`);
      const header = element.querySelector<HTMLElement>("[data-agent-header]");
      const gap = header ? parseFloat(getComputedStyle(header).paddingBottom) : 0;
      parent.style.setProperty("--edge-inset-start", `${bottom - gap}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(parent);
    if (row) observer.observe(row);
    return () => {
      observer.disconnect();
      parent.style.removeProperty("--agent-header-height");
      parent.style.removeProperty("--edge-inset-start");
    };
  }, [band]);
  return (
    <>
      {/* The faded band messages scroll under: with a mouse, it takes the pointer, so a message
          hidden there never reacts to it (its hover toolbar flickering in and out under the
          header), and hands the wheel on to the log. A touch still scrolls the log from here. */}
      <div
        aria-hidden="true"
        data-agent-header-shield=""
        // Clear of the log's scrollbar; the column's own controls come after it, so they stay on top.
        className="absolute top-0 right-ds-2 left-0 z-10 h-(--edge-inset-start) pointer-coarse:pointer-events-none"
        onWheel={(event) => {
          // Ctrl with the wheel is a zoom, not a scroll.
          if (event.ctrlKey) return;
          const log = root.current?.parentElement?.querySelector<HTMLElement>('[role="log"]');
          if (!log) return;
          // Lines or pages, as some mice report, in pixels.
          const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? log.clientHeight : 1;
          log.scrollBy({ left: event.deltaX * unit, top: event.deltaY * unit });
        }}
      />
      <div
        ref={root}
        data-floating-agent-header=""
        className="pointer-events-none absolute inset-x-0 top-ds-3 z-40 px-ds-gutter [&_[data-agent-header]>*]:pointer-events-auto"
      >
        {children}
      </div>
    </>
  );
}
