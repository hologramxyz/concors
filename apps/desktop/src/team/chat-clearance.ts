import { useLayoutEffect, useState, type RefObject } from "react";

// Keep the floating row above the project's input and any open thread. Observe the page only:
// the dock has its own composers, whose sizes must never feed back into their own placement.
const inputs = "form[data-team-composer], form.agent-composer-form";
const threads = "[data-team-thread-panel]";
const watched = `${inputs}, ${threads}`;

const none = { page: 0, rail: 0, thread: 0 };

/** The page beside the dock, which holds what the dock keeps clear of. */
const pageOf = (dock: HTMLElement | null) => dock?.parentElement?.querySelector("main") ?? null;

/** A thread with the channel beside it, rather than over it where there is no room for both. */
const besideThread = (main: HTMLElement | null) => {
  const thread = main?.querySelector<HTMLElement>(threads);
  return thread && getComputedStyle(thread).position !== "absolute" ? thread : null;
};

/**
 * The width a thread beside the channel takes from the dock's right: what it opens to, or none once
 * it is closing, so the dock is laid out once for the whole slide.
 */
function threadWidth(main: HTMLElement | null) {
  const thread = besideThread(main);
  if (!thread || thread.inert) return 0;
  // While it slides, its content already has the width it opens to.
  const content = thread.firstElementChild?.getBoundingClientRect().width ?? 0;
  return Math.round(Math.max(thread.getBoundingClientRect().width, content));
}

/** How wide the dock's part of the pane is: all of it, or the channel's column beside a thread. */
export function dockWidth(dock: HTMLElement | null) {
  return Math.max(0, (dock?.parentElement?.clientWidth ?? 0) - threadWidth(pageOf(dock)));
}

/**
 * Keeps the dock in the channel's column while a thread is open beside it, its right edge riding the
 * thread's as that slides or is dragged. Returns how far from the dock's foot a surface clears the
 * inputs there: `page` for the row of chats and the Bots panel, which reach across them; `rail` for
 * the rail, which has room beside the channel's input only with no thread open. `thread` is the
 * width the thread takes.
 */
export function useChatClearance(dock: RefObject<HTMLElement | null>, active: boolean) {
  const [clearance, setClearance] = useState(none);
  useLayoutEffect(() => {
    const layer = dock.current;
    const main = pageOf(layer);
    if (!active || !layer || !main) return;
    const measure = () => {
      const area = layer.getBoundingClientRect();
      const beside = besideThread(main);
      layer.style.right = beside ? `${beside.getBoundingClientRect().width}px` : "";
      const thread = threadWidth(main);
      let page = 0;
      let reply = 0;
      for (const input of main.querySelectorAll(inputs)) {
        const over = input.closest(threads);
        if (beside && over) continue;
        const box = input.getBoundingClientRect();
        if (!box.width || !box.height || box.bottom <= area.top + area.height / 2) continue;
        const space = Math.ceil(area.bottom - box.top);
        page = Math.max(page, space);
        if (over) reply = Math.max(reply, space);
      }
      const rail = thread ? page : reply;
      setClearance((prev) =>
        prev.page === page && prev.rail === rail && prev.thread === thread
          ? prev
          : { page, rail, thread },
      );
    };
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      resize.observe(main);
      for (const element of main.querySelectorAll(watched)) resize.observe(element);
      measure();
    };
    const changes = new MutationObserver((records) => {
      for (const record of records)
        for (const node of [...record.addedNodes, ...record.removedNodes])
          if (node instanceof Element && (node.matches(watched) || node.querySelector(watched)))
            return observe();
    });
    observe();
    changes.observe(main, { childList: true, subtree: true });
    return () => {
      changes.disconnect();
      resize.disconnect();
      layer.style.right = "";
    };
  }, [active, dock]);
  return active ? clearance : none;
}
