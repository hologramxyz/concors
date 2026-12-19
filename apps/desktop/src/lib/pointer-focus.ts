/** Where a ring belongs however focus got there, as the person is about to type. */
const TEXT_ENTRY = "input:not([type=radio], [type=checkbox]), textarea, [contenteditable]";

/**
 * WebKit, so the Mac app, treats focus set by script as keyboard focus even right after a click:
 * closing a menu with the mouse left a ring on the menu's trigger. This marks focus that follows
 * the pointer, for `focus-visible` in styles.css to skip, until a key is pressed.
 *
 * Text entries always match `focus-visible`, so it cannot tell how they were reached. A text entry
 * reached with Tab is marked `data-keyboard-focus` instead, for the full focus ring; one focused by
 * a click or by the app (the composer of an open chat) only steps its outline up a shade.
 */
export function markPointerFocus() {
  let pointer = false;
  let tabbing = false;
  window.addEventListener(
    "pointerdown",
    () => {
      pointer = true;
      tabbing = false;
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
      pointer = false;
      tabbing = event.key === "Tab";
      document.activeElement?.removeAttribute("data-pointer-focus");
    },
    true,
  );
  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches(TEXT_ENTRY)) {
      if (pointer) target.setAttribute("data-pointer-focus", "");
    } else if (tabbing) target.setAttribute("data-keyboard-focus", "");
  });
  document.addEventListener("focusout", (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    event.target.removeAttribute("data-pointer-focus");
    event.target.removeAttribute("data-keyboard-focus");
  });
}
