import type { Locator } from "@playwright/test";
import { composerGaps } from "../../apps/desktop/src/components/ui/composer-gaps.ts";

/**
 * A composer's gaps to its ink, read off a screenshot of the page (run at device scale 2). A centred
 * composer can start between two pixels, where each edge rounds its own way and a gap reads up to
 * half a pixel off, so it stands on whole pixels while it is read.
 */
export async function inkGaps(form: Locator) {
  // Nothing hovered: a tool's hover fill is not part of the resting composer.
  await form.page().mouse.move(0, 0);
  await form.evaluate((element: HTMLElement) => {
    const { left, top } = element.getBoundingClientRect();
    // By layout, not a transform, so what is inside it lands on whole pixels too.
    element.style.left = `${Math.round(left) - left}px`;
    element.style.top = `${Math.round(top) - top}px`;
  });
  try {
    const png = await form.page().screenshot({ scale: "device", animations: "disabled" });
    return await form.evaluate(composerGaps, png.toString("base64"));
  } finally {
    await form.evaluate((element: HTMLElement) => {
      element.style.removeProperty("left");
      element.style.removeProperty("top");
    });
  }
}
