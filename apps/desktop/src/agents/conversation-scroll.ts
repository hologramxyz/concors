import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { useConversation } from "./conversation";
import {
  HISTORY_PAGE_LIMIT,
  HISTORY_WINDOW,
  type ConversationHistory,
} from "./conversation-history";
import { atHistoryEdge, useHistoryInput } from "./history-input";
import {
  blockAcross,
  blockAt,
  firstBelow,
  heldTop,
  placeOf,
  type RowOffset,
} from "./message-geometry";
import type { MessageEntry } from "./message-index";

/** Sent to what scrolls inside a pane once the pane is in its new place in the page. */
export const PANE_MOVED = "concors:pane-moved";

/** How long after a wheel or key press its scroll (smooth or kinetic) is still the user's. */
const INPUT = 400;
const UP_KEYS = new Set(["ArrowUp", "PageUp", "Home"]);

interface ReadingPosition extends RowOffset {
  fallback: RowOffset | undefined;
  reset: number;
}

/** The anchor lives as long as its cached message window, even if the workspace unmounts. */
const readingPositions = new WeakMap<ConversationHistory, ReadingPosition>();

// Folded runs keep their boxes under the closed panel, outside reading order.
const ROW = "[data-message-id]:not([data-collapsed] *)";
function findMessage(viewport: HTMLElement, id: string) {
  return viewport.querySelector<HTMLElement>(`${ROW}[data-message-id="${CSS.escape(id)}"]`);
}

// A screen of text can be followed or preceded by hundreds of folded calls.
// Near one end of the scroll range the other page may still be on screen.
function wouldDisplace(
  viewport: HTMLElement,
  history: ConversationHistory,
  direction: "earlier" | "newer",
) {
  const boundary = history.evictionBoundary(direction);
  if (boundary === undefined) return false;
  const rows = viewport.querySelectorAll<HTMLElement>(ROW);
  const rect = viewport.getBoundingClientRect();
  if (direction === "earlier") {
    const last = rows[firstBelow(rows, rect.bottom, "top") - 1];
    return Number(last?.dataset.messagePosition) >= boundary;
  }
  const first = rows[firstBelow(rows, rect.top, "bottom")];
  return Number(first?.dataset.messagePosition) <= boundary;
}

/** Anchor a visible message, not total height: either edge may be trimmed as pages move. */
export function useConversationScroll(
  conversation: ReturnType<typeof useConversation>,
  visible: boolean,
) {
  const {
    ready,
    loading,
    error,
    hasEarlier,
    hasNewer,
    load,
    history,
    items,
    reset: historyReset,
  } = conversation;
  const scroll = useRef<HTMLDivElement>(null);
  const anchor = useRef<ReadingPosition | null>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  // A chat that got shorter may end before the message being read can stand where it did. The
  // position is kept, not replaced by the end it was pushed to, so a later layout can return to it.
  const displaced = useRef(false);
  // The viewport's width when the reading position was last taken.
  const measured = useRef(0);
  const jumping = useRef(false);
  const restored = useRef<{ history: ConversationHistory; reset: number } | null>(null);
  const newer = useRef(hasNewer);
  // Only scrolling the user caused may leave the bottom. Layout churn (a card collapsing, the
  // footer resizing, code highlighting in) moves scrollTop too, and reads like scrolling up.
  const input = useRef({ until: 0, up: false, pointer: false, touch: false });
  // Reserve the Latest button's space on the first render so an anchor near the bottom can fit.
  const [atBottom, setAtBottom] = useState(
    () => !hasNewer && readingPositions.get(history)?.reset !== historyReset,
  );
  const userScrolling = useCallback(() => {
    const { until, pointer, touch } = input.current;
    return pointer || touch || performance.now() < until;
  }, []);
  /** An upward wheel, key or drag is in flight: don't yank the viewport back down under it. */
  const holding = useCallback(() => {
    const { until, up, pointer, touch } = input.current;
    return pointer || touch || (up && performance.now() < until);
  }, []);
  const pin = useCallback(() => {
    const viewport = scroll.current;
    if (!viewport || holding()) return;
    displaced.current = false;
    viewport.scrollTop = viewport.scrollHeight;
    lastTop.current = viewport.scrollTop;
  }, [holding]);
  /** Puts the message being read back where it was, after a layout change moved it. */
  const hold = useCallback(() => {
    const viewport = scroll.current;
    displaced.current = false;
    if (!viewport || !anchor.current) return 0;
    for (const saved of [anchor.current, anchor.current.fallback]) {
      if (!saved) continue;
      const item = findMessage(viewport, saved.id);
      if (!item) continue;
      // A message whose elements changed since is held by its own top.
      const block = saved.block && blockAt(item, saved.block.path);
      const held = block ?? item;
      const top =
        block && saved.block ? heldTop(saved.block, placeOf(block, saved.block.until)) : saved.top;
      const offset = () => held.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      const moved = offset() - top;
      if (moved) viewport.scrollTop += moved;
      // Scrolling goes by whole pixels, so it lands beside where it aimed.
      const off = offset() - top;
      displaced.current = Math.abs(off) > 1;
      return off;
    }
    return 0;
  }, []);
  const remember = useCallback(() => {
    const viewport = scroll.current;
    if (!viewport?.clientHeight) return;
    measured.current = viewport.clientWidth;
    if (following.current && !newer.current) {
      anchor.current = null;
      readingPositions.delete(history);
      return;
    }
    const top = viewport.getBoundingClientRect().top;
    const rows = viewport.querySelectorAll<HTMLElement>(ROW);
    const index = firstBelow(rows, top, "bottom");
    const item = rows[index];
    if (!item?.dataset.messageId || !restored.current) return;
    // A page can start mid-turn. When earlier calls join its first folded group,
    // the header takes a new ID. The next row still identifies the same place.
    const next = index === 0 ? rows[1] : undefined;
    const place = (row: HTMLElement, id: string): RowOffset => {
      const across = blockAcross(row, top);
      const placed = across && placeOf(across.block, across.until);
      return {
        id,
        top: row.getBoundingClientRect().top - top,
        block: across &&
          placed && {
            ...placed,
            top: placed.top - top,
            path: across.path,
            until: across.until,
          },
      };
    };
    anchor.current = {
      ...place(item, item.dataset.messageId),
      fallback: next?.dataset.messageId ? place(next, next.dataset.messageId) : undefined,
      reset: restored.current.reset,
    };
    readingPositions.set(history, anchor.current);
  }, [history]);
  /** Remembers where a hold aimed, `off` from where it landed, so holds do not add up to a drift. */
  const keep = useCallback(
    (off: number) => {
      if (displaced.current) return;
      remember();
      const kept = anchor.current;
      if (!off || !kept) return;
      for (const row of [kept, kept.fallback]) {
        if (!row) continue;
        row.top -= off;
        if (row.block) row.block.top -= off;
      }
    },
    [remember],
  );
  // Movement is toward one particular page boundary. A prepend can leave us in
  // the buffer (even at the top) when calls fold together. Neither its resize
  // nor the scroll event from restoring the anchor asks for another page.
  const travel = useRef<{ direction: "earlier" | "newer"; boundary: string } | null>(null);
  const first = items[0]?.id;
  const last = items.at(-1)?.id;
  const roomForPage = items.length + HISTORY_PAGE_LIMIT <= HISTORY_WINDOW;
  const edges = useCallback(() => {
    const viewport = scroll.current;
    if (!visible || !viewport?.clientHeight || !ready || error || jumping.current) return;
    const edge = () => {
      const range = viewport.scrollHeight - viewport.clientHeight;
      // A long run of folded tools can fit on one screen. Fill an initial short page,
      // but never automatically evict the tail or bounce between two short windows.
      if (range <= 1) return hasEarlier && roomForPage && !hasNewer ? "earlier" : null;
      // Give the daemon a screen of runway, without overlapping the two trigger zones.
      const buffer = Math.min(range / 3, Math.max(320, viewport.clientHeight * 1.5));
      if (
        hasEarlier &&
        !following.current &&
        travel.current?.direction === "earlier" &&
        travel.current.boundary === first &&
        viewport.scrollTop < buffer &&
        !wouldDisplace(viewport, history, "earlier")
      )
        return "earlier";
      if (
        hasNewer &&
        travel.current?.direction === "newer" &&
        travel.current.boundary === last &&
        range - viewport.scrollTop < buffer &&
        !wouldDisplace(viewport, history, "newer")
      )
        return "newer";
      return null;
    };
    const direction = edge();
    if (direction && direction !== loading)
      void load(
        direction,
        () => scroll.current === viewport && !!viewport.clientHeight && edge() === direction,
      );
  }, [
    visible,
    ready,
    loading,
    error,
    hasEarlier,
    hasNewer,
    roomForPage,
    first,
    last,
    history,
    load,
  ]);
  // Prefetch never evicts a visible row. Scrolling past a hard stop explicitly
  // requests the next window, including when all its rows fold into one header.
  const historyInput = useHistoryInput((list, direction) => {
    if (
      !visible ||
      !ready ||
      loading ||
      error ||
      jumping.current ||
      Math.abs(list.scrollTop - lastTop.current) > 1 ||
      !atHistoryEdge(list, direction)
    )
      return;
    const earlier = direction === "earlier";
    const boundary = earlier ? first : last;
    if (!boundary || !(earlier ? hasEarlier : hasNewer)) return;
    const request = { direction, boundary };
    travel.current = request;
    void load(
      direction,
      () =>
        scroll.current === list &&
        !!list.clientHeight &&
        travel.current === request &&
        atHistoryEdge(list, direction),
    );
  });
  const onScroll = useCallback(() => {
    const viewport = scroll.current;
    if (!visible || !viewport?.clientHeight || jumping.current) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    const user = userScrolling();
    // Reaching the end by moving up is a clamp (the chat got shorter), not the reader arriving.
    if (
      !user &&
      !following.current &&
      !hasNewer &&
      anchor.current &&
      distance < 2 &&
      viewport.scrollTop < lastTop.current
    )
      displaced.current = true;
    if (user) displaced.current = false;
    // A pane dragged narrower has rewrapped again by the time the last hold's scroll event is
    // heard: what is on screen now is not where the reader is, until the resize puts them back.
    else if (displaced.current || (anchor.current && viewport.clientWidth !== measured.current)) {
      lastTop.current = viewport.scrollTop;
      return;
    }
    if (user && viewport.scrollTop !== lastTop.current && first && last)
      travel.current =
        viewport.scrollTop < lastTop.current
          ? { direction: "earlier", boundary: first }
          : { direction: "newer", boundary: last };
    // At the very bottom a lower scrollTop is a clamp (the viewport grew), never a scroll up.
    if (hasNewer) following.current = false;
    else if (distance < 2) following.current = true;
    else if (user && viewport.scrollTop < lastTop.current) following.current = false;
    else if (user && viewport.scrollTop > lastTop.current && distance < 80)
      following.current = true;
    // Anything else that moved a follower (the composer resizing, a clamp) snaps back before paint.
    if (following.current && !hasNewer && !user && distance >= 2) pin();
    // The scroll event of our own hold arrives a frame later, when the pane may have been laid out
    // again: it says nothing new about where the reader is.
    const echo = !user && !!anchor.current && viewport.scrollTop === lastTop.current;
    lastTop.current = viewport.scrollTop;
    history.setFollowing(following.current);
    setAtBottom(following.current);
    if (!echo || following.current) remember();
    edges();
  }, [visible, hasNewer, history, remember, edges, userScrolling, pin, first, last]);
  useLayoutEffect(() => {
    newer.current = hasNewer;
    const viewport = scroll.current;
    if (!visible || !viewport?.clientHeight) return;
    if (restored.current?.history !== history || restored.current.reset !== historyReset) {
      restored.current = { history, reset: historyReset };
      const saved = readingPositions.get(history);
      // A reloaded window (the history changed under it) keeps the reader on the message they
      // were reading when it is still there; only a window that lost it goes to the bottom.
      anchor.current =
        saved && (saved.reset === historyReset || findMessage(viewport, saved.id))
          ? { ...saved, reset: historyReset }
          : null;
      following.current = !anchor.current && !hasNewer;
    }
    let off = 0;
    if (following.current && !hasNewer) pin();
    else off = hold();
    lastTop.current = viewport.scrollTop;
    history.setFollowing(following.current && !hasNewer);
    setAtBottom(following.current && !hasNewer);
    keep(off);
  }, [items, historyReset, hasNewer, history, visible, keep, pin, hold]);
  useEffect(() => {
    const viewport = scroll.current;
    const content = viewport?.firstElementChild;
    if (!viewport || !content || !visible) return;
    const observer = new ResizeObserver(() => {
      let off = 0;
      if (following.current && !hasNewer) pin();
      // A pane that changes width rewraps every row above the reader: the same scrollTop is then
      // another message, or past the end. Their own scrolling is left alone.
      else if (!userScrolling()) {
        off = hold();
        lastTop.current = viewport.scrollTop;
      }
      keep(off);
      edges();
    });
    observer.observe(content);
    observer.observe(viewport);
    edges();
    return () => observer.disconnect();
  }, [visible, hasNewer, keep, edges, pin, hold, userScrolling]);
  useEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    let timer = 0;
    // An upward scroll nothing consumed (a nested scroller, the top) leaves us following, and
    // content that grew while we held still needs pinning.
    const settle = () => {
      if (following.current && !newer.current) pin();
    };
    const intend = (up: boolean) => {
      input.current.until = performance.now() + INPUT;
      input.current.up = up;
      clearTimeout(timer);
      timer = window.setTimeout(settle, INPUT);
    };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || !event.deltaY) return;
      intend(event.deltaY < 0);
    };
    const key = (event: KeyboardEvent) => {
      if ((event.target as Element).closest("input, textarea, [contenteditable]")) return;
      // Any key counts: Tab can scroll a focused message into view too.
      intend(UP_KEYS.has(event.key) || (event.key === " " && event.shiftKey));
    };
    // Dragging the scrollbar, selecting text past the edge, or panning a touch screen.
    const press = (event: PointerEvent) => {
      if (event.pointerType !== "touch") input.current.pointer = true;
    };
    const release = () => {
      if (!input.current.pointer) return;
      input.current.pointer = false;
      settle();
    };
    // Some engines swallow pointerup after a scrollbar drag.
    const move = (event: PointerEvent) => {
      if (!event.buttons) release();
    };
    const touch = () => {
      input.current.touch = true;
    };
    const untouch = () => {
      // A finger lifted off something else (the sidebar's button) scrolled nothing here.
      if (!input.current.touch) return;
      input.current.touch = false;
      intend(true); // momentum keeps scrolling after the finger lifts
    };
    const blur = () => {
      input.current.touch = false;
      release();
    };
    // A pane moved to another place in the page comes back at a scroll offset from its old width.
    const moved = () => {
      if (following.current && !newer.current) pin();
      else {
        hold();
        lastTop.current = viewport.scrollTop;
      }
    };
    viewport.addEventListener("wheel", wheel, { passive: true });
    viewport.addEventListener("keydown", key);
    viewport.addEventListener("pointerdown", press);
    viewport.addEventListener("touchstart", touch, { passive: true });
    viewport.addEventListener(PANE_MOVED, moved);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("touchend", untouch);
    window.addEventListener("touchcancel", untouch);
    window.addEventListener("blur", blur);
    return () => {
      clearTimeout(timer);
      viewport.removeEventListener("wheel", wheel);
      viewport.removeEventListener("keydown", key);
      viewport.removeEventListener("pointerdown", press);
      viewport.removeEventListener("touchstart", touch);
      viewport.removeEventListener(PANE_MOVED, moved);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("touchend", untouch);
      window.removeEventListener("touchcancel", untouch);
      window.removeEventListener("blur", blur);
    };
  }, [pin, hold]);
  const latest = () => {
    travel.current = null;
    following.current = true;
    history.setFollowing(true);
    anchor.current = null;
    readingPositions.delete(history);
    if (hasNewer || loading) void load("latest");
    else if (scroll.current) {
      scroll.current.scrollTop = scroll.current.scrollHeight;
      lastTop.current = scroll.current.scrollTop;
      setAtBottom(true);
    }
  };
  const jumpToMessage = useCallback(
    async (entry: MessageEntry) => {
      following.current = false;
      history.setFollowing(false);
      setAtBottom(false);
      anchor.current = null;
      travel.current = null;
      jumping.current = true;
      try {
        await history.reveal(entry.position);
        // Commit the fetched window before measuring or resuming edge loading.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const viewport = scroll.current;
        const target = viewport?.querySelector<HTMLElement>(
          `[data-user-message="${CSS.escape(entry.id)}"]`,
        );
        if (!viewport || !target) throw new Error("This message is no longer available.");
        const inset = Math.max(
          16,
          Number.parseFloat(getComputedStyle(viewport).scrollPaddingTop) || 0,
        );
        viewport.scrollTop +=
          target.getBoundingClientRect().top - viewport.getBoundingClientRect().top - inset;
        target.focus({ preventScroll: true });
        target.animate([{ backgroundColor: "var(--muted)" }, { backgroundColor: "transparent" }], {
          duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700,
        });
        remember();
      } finally {
        requestAnimationFrame(() => {
          jumping.current = false;
          // The DOM may contain a different window than this callback's render.
          scroll.current?.dispatchEvent(new Event("scroll"));
        });
      }
    },
    [history, remember],
  );
  return {
    scroll,
    onScroll,
    atBottom,
    latest,
    jumpToMessage,
    historyInput,
  };
}
