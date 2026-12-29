import { useLayoutEffect, useState, type RefObject } from "react";

// Keep the floating row above the project's input and any open thread. Observe the page only:
// the dock has its own composers, whose sizes must never feed back into their own placement.
const inputs = "form[data-team-composer], form.agent-composer-form";

const none = { page: 0, thread: 0 };

/**
 * How far from the dock's foot a surface clears the inputs on the page: `page` all of them, for the
 * row of chats and the Bots panel, which reach across it; `thread` an open thread's reply box, for
 * the rail, since a thread runs to the window's edge under it. Other inputs end beside the rail.
 */
export function useChatClearance(dock: RefObject<HTMLElement | null>, active: boolean) {
  const [clearance, setClearance] = useState(none);
  useLayoutEffect(() => {
    const main = dock.current?.parentElement?.querySelector("main");
    if (!active || !main) return;
    const measure = () => {
      const area = dock.current?.getBoundingClientRect();
      if (!area) return;
      let page = 0;
      let thread = 0;
      for (const input of main.querySelectorAll(inputs)) {
        const box = input.getBoundingClientRect();
        if (!box.width || !box.height || box.bottom <= area.top + area.height / 2) continue;
        const space = Math.ceil(area.bottom - box.top);
        page = Math.max(page, space);
        if (input.closest("[data-team-thread-panel]")) thread = Math.max(thread, space);
      }
      setClearance((prev) =>
        prev.page === page && prev.thread === thread ? prev : { page, thread },
      );
    };
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      resize.observe(main);
      for (const input of main.querySelectorAll(inputs)) resize.observe(input);
      measure();
    };
    const changes = new MutationObserver((records) => {
      for (const record of records)
        for (const node of [...record.addedNodes, ...record.removedNodes])
          if (node instanceof Element && (node.matches(inputs) || node.querySelector(inputs)))
            return observe();
    });
    observe();
    changes.observe(main, { childList: true, subtree: true });
    return () => {
      changes.disconnect();
      resize.disconnect();
    };
  }, [active, dock]);
  return active ? clearance : none;
}
