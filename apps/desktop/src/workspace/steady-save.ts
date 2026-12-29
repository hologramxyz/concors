import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

/** How long a workspace save may be pending before controls take their busy look. */
export const BUSY_LOOK_DELAY_MS = 500;

/**
 * Calls `show` once `delay` has passed with the save still pending. Most saves settle in a tenth
 * of a second, and dimming every control for that long reads as a flash. Returns a cancel for when
 * the save settles first.
 */
export function afterBusyDelay(show: () => void, delay = BUSY_LOOK_DELAY_MS): () => void {
  const timer = setTimeout(show, delay);
  return () => clearTimeout(timer);
}

/** Whether controls should look busy: only once `pending` has lasted `delay`. */
export function useBusyLook(pending: boolean, delay = BUSY_LOOK_DELAY_MS): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const cancel = afterBusyDelay(() => setShown(true), delay);
    return () => {
      cancel();
      setShown(false);
    };
  }, [pending, delay]);
  return pending && shown;
}

let quick = false;
const listeners = new Set<() => void>();
/**
 * Whether a save is pending but not yet long enough to look busy. Set when a save starts, before
 * the render that disables controls, and kept in step by the app after each render.
 */
function setQuickSave(value: boolean) {
  if (quick === value) return;
  quick = value;
  for (const notify of listeners) notify();
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}
function useQuickSave(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => quick,
    () => false,
  );
}

const STEADY = "data-steady-while-saving";
const CONTROLS = [
  "button:enabled",
  "input:enabled",
  "textarea:enabled",
  "select:enabled",
  "[role='separator']:not([aria-disabled='true'])",
  "[role^='menuitem']:not([aria-disabled='true'])",
].join(", ");

/**
 * Marks the controls that are enabled and fully shown just before a save starts. A control the save
 * disables then keeps its look while the save is quick (see `styles.css`); one already disabled for
 * its own reason is never marked, so it never brightens.
 */
export function markSteadyControls(
  root: ParentNode = document,
  opacity = (control: Element) => getComputedStyle(control).opacity,
) {
  clearSteadyControls(root);
  // One that shows only on hover, or is fading, keeps the look its own rules give it.
  for (const control of root.querySelectorAll(CONTROLS))
    if (opacity(control) === "1") control.setAttribute(STEADY, "");
}

export function clearSteadyControls(root: ParentNode = document) {
  for (const control of root.querySelectorAll(`[${STEADY}]`)) control.removeAttribute(STEADY);
}

/**
 * For a control the save alone disables that can first appear during a quick save, such as a
 * split's new pane or the search opened just after a resize: `markSteadyControls` only sees what
 * is already there, so such a control is marked as it is drawn and keeps its look the same way.
 * Its own attribute, so clearing the marks as a save starts never takes it off.
 */
export function useSteadyInSave(): { "data-steady-in-save"?: "" } {
  return useQuickSave() ? { "data-steady-in-save": "" } : {};
}

/**
 * `shown` as it was before a quick save started, for a control that hides while saving: it stays
 * in place for that moment and hides only once the save looks busy. Whether it can be used still
 * follows the save itself.
 */
export function useShownThroughQuickSave(shown: boolean): boolean {
  const quick = useQuickSave();
  const [before, setBefore] = useState(shown);
  if (!quick && before !== shown) setBefore(shown);
  return quick ? before : shown;
}

/**
 * The app's one delayed look for its workspace saves: whether controls look busy yet. While a save
 * is quick, the controls it disables keep their look (see `holdLookForSave`).
 */
export function useSteadyLook(pending: boolean): boolean {
  const busyLook = useBusyLook(pending);
  const quickSave = pending && !busyLook;
  useLayoutEffect(() => setQuickSave(quickSave));
  useLayoutEffect(() => {
    if (!quickSave) return;
    document.documentElement.dataset["quickSave"] = "";
    return () => {
      delete document.documentElement.dataset["quickSave"];
      clearSteadyControls();
    };
  }, [quickSave]);
  return busyLook;
}

/** Called as a save starts, before the render that disables controls. */
export function holdLookForSave(busyLook: boolean) {
  // A save that starts while another already looks busy looks busy at once.
  if (busyLook) return;
  markSteadyControls();
  setQuickSave(true);
}
