import { expect, type Page } from "@playwright/test";

interface Point {
  x: number;
  y: number;
}

/**
 * How far each pixel of a column is from the surface's own colour (read at `surface`, where nothing
 * is drawn), going from `from` to `to`, either way.
 */
export async function columnOf(page: Page, x: number, from: number, to: number, surface: Point) {
  const png = (await page.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(
    async ({ png, x, from, to, surface }) => {
      const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const pen = new OffscreenCanvas(image.width, image.height).getContext("2d");
      if (!pen) throw new Error("No canvas to read the screenshot with");
      pen.drawImage(image, 0, 0);
      const own = pen.getImageData(Math.round(surface.x), Math.round(surface.y), 1, 1).data;
      return Array.from({ length: Math.round(Math.abs(to - from)) }, (_, step) => {
        const y = from < to ? Math.round(from) + step : Math.round(from) - 1 - step;
        const pixel = pen.getImageData(Math.round(x), y, 1, 1).data;
        return Math.max(
          ...[0, 1, 2].map((part) => Math.abs((pixel[part] ?? 0) - (own[part] ?? 0))),
        );
      });
    },
    { png, x, from, to, surface },
  );
}

/** How far before the zone the column starts. */
export const BEFORE_ZONE = 16;

/**
 * No line where an edge fade starts: along a filled row that lies across the zone's start (`steps`,
 * from 16 before it to the edge), the fill is whole until the zone, then goes in small steps, the
 * first of them the smallest, and is gone at the edge. Judged up to where the row itself ends,
 * `inside` the zone, and as a share of its own contrast, so the same for a black row and a faint
 * grey one, plus one level of rounding.
 */
export function expectNoHardLine(
  steps: number[],
  inside: number,
  where: string,
  // A longer zone takes smaller steps. Given where the column stops short of the edge.
  zone = steps.length - BEFORE_ZONE,
) {
  const full = steps[0] ?? 0;
  const said = `${where}: ${steps.join(" ")}`;
  expect(full, `${said} (the row is there to begin with)`).toBeGreaterThan(8);
  expect(inside, `${said} (the row reaches into the zone)`).toBeGreaterThanOrEqual(12);
  for (let at = 1; at < Math.min(steps.length, BEFORE_ZONE + inside - 1); at++) {
    const jump = Math.abs((steps[at] ?? 0) - (steps[at - 1] ?? 0));
    const share = (at <= BEFORE_ZONE + 4 ? 1.1 : 2.5) / zone;
    expect(jump, `${said} (pixel ${at - BEFORE_ZONE} of the zone)`).toBeLessThanOrEqual(
      full * share + 1,
    );
  }
  // What floats past the edge may cast a faint shadow on its last pixels.
  expect(steps.at(-1) ?? 0, said).toBeLessThanOrEqual(6);
}
