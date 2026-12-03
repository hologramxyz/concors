import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { canReview, reviewKey, type OverviewRow } from "./overview-model";

/**
 * Which Needs you item's review card is open, and stepping through the others ("1 of 3"). The card
 * is anchored to its row's trigger (`data-overview-review` under `list`); once its item is answered
 * and leaves the list, the card moves on to the next one still listed, or closes. `enabled` is off
 * where there is no card (a phone, or the list out of view), which closes an open one.
 */
export function useReviewSelection<Row extends OverviewRow>(
  rows: readonly Row[],
  enabled: boolean,
  list: RefObject<HTMLElement | null>,
) {
  const [selected, setSelected] = useState<{
    key: string;
    trigger: HTMLButtonElement;
    following: string[];
  } | null>(null);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const reviewable = rows.filter((row) => row.group === "Needs you" && canReview(row));
  const keys = reviewable.map(reviewKey);
  const position = selected ? keys.indexOf(selected.key) : -1;
  const active = enabled ? reviewable[position] : undefined;
  const choose = (key: string, trigger: HTMLButtonElement, following: string[]) => {
    returnFocusRef.current = trigger;
    setSelected({ key, trigger, following });
  };
  const findTrigger = (key: string) =>
    list.current?.querySelector<HTMLButtonElement>(`[data-overview-review="${CSS.escape(key)}"]`);
  useLayoutEffect(() => {
    if (!selected) return;
    const findTrigger = (key: string) =>
      list.current?.querySelector<HTMLButtonElement>(`[data-overview-review="${CSS.escape(key)}"]`);
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      if (!enabled) {
        returnFocusRef.current = null;
        setSelected(null);
      } else if (position < 0) {
        for (const [index, key] of selected.following.entries()) {
          const trigger = findTrigger(key);
          if (trigger) {
            choose(key, trigger, selected.following.slice(index + 1));
            return;
          }
        }
        setSelected(null);
      }
    });
    return () => {
      current = false;
    };
  }, [enabled, list, position, selected]);
  const close = () => setSelected(null);
  return {
    selected,
    keys,
    position,
    active,
    returnFocusRef,
    close,
    /** Opens a row's card, or closes it when it is the one open. */
    toggle: (row: OverviewRow, trigger: HTMLButtonElement) => {
      const key = reviewKey(row);
      if (selected?.key === key) close();
      else choose(key, trigger, keys.slice(keys.indexOf(key) + 1));
    },
    move: (offset: number) => {
      const index = position + offset;
      const key = keys[index];
      const trigger = key && findTrigger(key);
      if (key && trigger) {
        trigger.scrollIntoView({ block: "nearest" });
        choose(key, trigger, keys.slice(index + 1));
      }
    },
  };
}
