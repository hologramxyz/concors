import { expect } from "storybook/test";

/**
 * A Foundations page scrolls to its end: nothing that clips the page keeps the person from
 * scrolling it, and its last element comes into view.
 */
export async function scrollsToEnd(canvasElement: HTMLElement) {
  let last: Element = canvasElement;
  while (last.lastElementChild) last = last.lastElementChild;
  for (let box = last.parentElement; box; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight + 1) continue;
    const overflow = getComputedStyle(box).overflowY;
    await expect(`${box.tagName.toLowerCase()} overflow-y ${overflow}`).not.toMatch(/hidden|clip/);
  }
  last.scrollIntoView({ block: "end" });
  const box = last.getBoundingClientRect();
  await expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
  await expect(box.bottom).toBeGreaterThan(0);
}
