import { useLayoutEffect, useState, type RefObject } from "react";

// Keep the floating row above the project's input and any open thread. Observe the page only:
// the dock has its own composers, whose sizes must never feed back into their own placement.
const inputs = "form[data-team-composer], form.agent-composer-form";

export function useChatClearance(dock: RefObject<HTMLElement | null>, active: boolean) {
  const [bottom, setBottom] = useState(0);
  useLayoutEffect(() => {
    const page = dock.current?.parentElement?.querySelector("main");
    if (!active || !page) return;
    const measure = () => {
      const area = dock.current?.getBoundingClientRect();
      if (!area) return;
      let space = 0;
      for (const input of page.querySelectorAll(inputs)) {
        const box = input.getBoundingClientRect();
        if (box.width && box.height && box.bottom > area.top + area.height / 2)
          space = Math.max(space, area.bottom - box.top);
      }
      setBottom(Math.ceil(space));
    };
    const resize = new ResizeObserver(measure);
    const observe = () => {
      resize.disconnect();
      resize.observe(page);
      for (const input of page.querySelectorAll(inputs)) resize.observe(input);
      measure();
    };
    const changes = new MutationObserver((records) => {
      for (const record of records)
        for (const node of [...record.addedNodes, ...record.removedNodes])
          if (node instanceof Element && (node.matches(inputs) || node.querySelector(inputs)))
            return observe();
    });
    observe();
    changes.observe(page, { childList: true, subtree: true });
    return () => {
      changes.disconnect();
      resize.disconnect();
    };
  }, [active, dock]);
  return active ? bottom : 0;
}
