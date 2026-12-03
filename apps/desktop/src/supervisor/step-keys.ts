/** Whether the arrow keys belong to what has focus: a field being typed in, or a menu or list. */
export function stepKeysBusy(target: EventTarget | null): boolean {
  const element = target as Partial<Pick<Element, "closest">> | null;
  if (typeof element?.closest !== "function") return false;
  if (element.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"))
    return true;
  return !!element.closest(
    "[role='menu'], [role='listbox'], [role='radiogroup'], [role='slider'], [role='tablist']",
  );
}
