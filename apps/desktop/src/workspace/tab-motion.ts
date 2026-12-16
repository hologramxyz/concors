import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Opens a tab that was added while its workspace's tabs were on screen (`.project-tab[data-opening]`
 * in styles.css). Tabs drawn because their workspace or page came back do not open again.
 */
export function useTabsOpening(
  list: RefObject<HTMLElement | null>,
  scope: string | undefined,
  /** The tabs' ids in order, comma-separated. */
  order: string | undefined,
) {
  const shown = useRef<{ scope: string | undefined; ids: ReadonlySet<string> } | null>(null);
  useLayoutEffect(() => {
    const ids = new Set(order ? order.split(",") : []);
    const before = shown.current;
    shown.current = { scope, ids };
    if (!before || before.scope !== scope || !list.current) return;
    for (const id of ids) {
      if (before.ids.has(id)) continue;
      const tab = list.current.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(id)}"]`);
      if (!tab) continue;
      tab.style.setProperty("--tab-width", `${tab.getBoundingClientRect().width}px`);
      tab.dataset["opening"] = "";
    }
  }, [list, scope, order]);
}
