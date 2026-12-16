/** Where a ring belongs however focus got there, as the person is about to type. */
const TEXT_ENTRY = "input:not([type=radio], [type=checkbox]), textarea, [contenteditable]";

/**
 * WebKit, so the Mac app, treats focus set by script as keyboard focus even right after a click:
 * closing a menu with the mouse left a ring on the menu's trigger. This marks focus that follows
 * the pointer, for `focus-visible` in styles.css to skip, until a key is pressed.
 */
export function markPointerFocus() {
  let pointer = false;
  // Whether the last key was Tab, so a text field it lands in was reached from the keyboard.
  let tabbed = false;
  window.addEventListener(
    "pointerdown",
    () => {
      pointer = true;
      tabbed = false;
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
      pointer = false;
      tabbed = event.key === "Tab";
      document.activeElement?.removeAttribute("data-pointer-focus");
    },
    true,
  );
  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (pointer && !target.matches(TEXT_ENTRY)) target.setAttribute("data-pointer-focus", "");
    // A text field Tab moved to, for fields that show keyboard focus only (`data-tab-focus`).
    if (tabbed && target.matches(TEXT_ENTRY)) target.setAttribute("data-tab-focus", "");
  });
  document.addEventListener("focusout", (event) => {
    if (!(event.target instanceof HTMLElement)) return;
    event.target.removeAttribute("data-pointer-focus");
    event.target.removeAttribute("data-tab-focus");
  });
}
