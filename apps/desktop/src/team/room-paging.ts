import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react";
import { firstBelow } from "@/agents/message-geometry";
import { atHistoryEdge, useHistoryInput, type HistoryEdge } from "@/agents/history-input";
import type { useConversation } from "@/agents/conversation";
import { HISTORY_PAGE_LIMIT, HISTORY_WINDOW } from "@/agents/conversation-history";

function visibleRow(list: HTMLElement) {
  const top = list.getBoundingClientRect().top;
  const rows = list.querySelectorAll<HTMLElement>("[data-team-message]");
  const row = rows[firstBelow(rows, top, "bottom")];
  return row && { row, offset: row.getBoundingClientRect().top - top };
}

export function useRoomPaging({
  log,
  nearEnd: nearEndRef,
  scrolledTo: scrolledToRef,
  machine,
  earlier,
  loading,
  failed,
  cursor,
  room,
  active,
}: {
  log: RefObject<HTMLDivElement | null>;
  nearEnd: RefObject<boolean>;
  scrolledTo: RefObject<number>;
  machine: ReturnType<typeof useConversation> | undefined;
  earlier: (() => Promise<void>) | undefined;
  loading: boolean;
  failed: boolean;
  cursor: string | undefined;
  room: string;
  active: boolean;
}) {
  const pending = useRef<{
    list: HTMLElement;
    anchor: ReturnType<typeof visibleRow>;
    edge: HistoryEdge;
    fill: boolean;
  } | null>(null);
  const request = (
    list: HTMLElement,
    edge: HistoryEdge,
    mode: "scroll" | "fill" | "retry" = "scroll",
  ) => {
    if (pending.current || !active || (failed && mode !== "retry") || loading || !list.clientHeight)
      return;
    if (edge === "earlier" ? !earlier : !machine?.hasNewer) return;
    const page = { list, anchor: visibleRow(list), edge, fill: mode === "fill" };
    pending.current = page;
    // A local machine trims the opposite end. Do not evict a reader who turned around.
    if (machine) {
      void machine.load(
        edge,
        () => pending.current === page && log.current === list && !!list.clientHeight,
      );
    } else void earlier?.();
  };
  const input = useHistoryInput((list, edge) => {
    if (edge === "earlier" && list.scrollTop > 0 && list.querySelector("[data-growing]"))
      nearEndRef.current = false;
    if (atHistoryEdge(list, edge)) request(list, edge);
  });
  const scroll = (list: HTMLElement, edge: HistoryEdge) => {
    const range = list.scrollHeight - list.clientHeight;
    if (pending.current) {
      if (machine && edge !== pending.current.edge) pending.current = null;
      else pending.current.anchor = visibleRow(list);
      return;
    }
    const left = edge === "earlier" ? list.scrollTop : range - list.scrollTop;
    if (left <= Math.min(range / 3, list.clientHeight)) request(list, edge);
  };

  const restored = useRef(false);
  useLayoutEffect(() => {
    restored.current = false;
    const page = pending.current;
    if (!page || loading) return;
    pending.current = null;
    const { list, anchor } = page;
    if (log.current !== list || failed) return;
    if (page.fill && nearEndRef.current) {
      list.scrollTop = list.scrollHeight;
      scrolledToRef.current = list.scrollTop;
      return;
    }
    if (!anchor) return;
    restored.current = true;
    if (list.contains(anchor.row)) {
      list.scrollTop +=
        anchor.row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.offset;
    } else {
      // A tool-only page can displace every visible bubble.
      list.scrollTop = page.edge === "earlier" ? list.scrollHeight : 0;
    }
    scrolledToRef.current = list.scrollTop;
    nearEndRef.current = !machine?.hasNewer && atHistoryEdge(list, "newer");
  });

  // Fill a short initial page. A poll or a failed read at the same cursor must
  // never start a loop, nor should filling evict the most recent machine rows.
  const filled = useRef<string | null>(null);
  const fill = useEffectEvent(() => {
    const list = log.current;
    if (
      !active ||
      !cursor ||
      !list?.clientHeight ||
      loading ||
      failed ||
      !earlier ||
      list.scrollHeight > list.clientHeight + 1 ||
      !nearEndRef.current ||
      (machine && (machine.hasNewer || machine.items.length + HISTORY_PAGE_LIMIT > HISTORY_WINDOW))
    )
      return;
    const key = room + ":" + cursor;
    if (filled.current === key) return;
    filled.current = key;
    request(list, "earlier", "fill");
  });
  useEffect(() => {
    fill();
  }, [room, active, cursor, loading]);
  const retry = () => {
    const edge = machine?.error?.direction ?? "earlier";
    if (edge === "latest") void machine?.load("latest");
    else if (log.current) request(log.current, edge, "retry");
  };
  return { input, scroll, restored, retry };
}

/** Pins, artifacts and search results are newest first. A page can have no
 * matches, so wait for downward input instead of draining the whole archive. */
export function useOlderResults(load: (() => void) | undefined) {
  const input = useHistoryInput((list, edge) => {
    if (edge === "newer" && atHistoryEdge(list, edge)) load?.();
  });
  return {
    ...input,
    onScroll({ currentTarget }: { currentTarget: HTMLElement }) {
      if (atHistoryEdge(currentTarget, "newer")) load?.();
    },
  };
}
