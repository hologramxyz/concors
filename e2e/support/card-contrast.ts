import type { Locator } from "@playwright/test";

/**
 * The contrast of each text in `card` (its title, text and button) against what is drawn behind it,
 * read off a screenshot without the text: its lowest, over every pixel of the text's box.
 */
export async function cardContrast(card: Locator) {
  const page = card.page();
  const hide = await page.addStyleTag({
    content: "[data-slot=sidebar-card] * { -webkit-text-fill-color: transparent !important }",
  });
  const png = (await page.screenshot({ animations: "disabled" })).toString("base64");
  const found = await card.evaluate(async (element, png) => {
    const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const pen = new OffscreenCanvas(image.width, image.height).getContext("2d");
    const ink = new OffscreenCanvas(1, 1).getContext("2d");
    if (!pen || !ink) throw new Error("No canvas to read the screenshot with");
    pen.drawImage(image, 0, 0);
    const luminance = (rgb: ArrayLike<number>) =>
      [0.2126, 0.7152, 0.0722].reduce((sum, weight, part) => {
        const value = (rgb[part] ?? 0) / 255;
        return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      }, 0);
    return [...element.querySelectorAll("p, button:not([aria-label])")].map((text) => {
      ink.clearRect(0, 0, 1, 1);
      ink.fillStyle = getComputedStyle(text).color;
      ink.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = ink.getImageData(0, 0, 1, 1).data;
      const words = document.createRange();
      words.selectNodeContents(text);
      const box = words.getBoundingClientRect();
      const { data } = pen.getImageData(box.left, box.top, box.width, box.height);
      let least = 21;
      for (let at = 0; at < data.length; at += 4) {
        const pixel = data.subarray(at, at + 3);
        const behind = luminance(pixel);
        // Secondary text is translucent, so what it looks like depends on what is behind it.
        const own = luminance(
          [red, green, blue].map(
            (value, part) => (value * alpha + (pixel[part] ?? 0) * (255 - alpha)) / 255,
          ),
        );
        least = Math.min(least, (Math.max(own, behind) + 0.05) / (Math.min(own, behind) + 0.05));
      }
      return { text: text.textContent, contrast: Math.round(least * 100) / 100 };
    });
  }, png);
  await hide.evaluate((style: HTMLElement) => style.remove());
  return found;
}
