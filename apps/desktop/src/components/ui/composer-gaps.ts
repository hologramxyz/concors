/**
 * A composer's inner gaps as a person sees them: read off the pixels of a screenshot of the window,
 * in CSS pixels from the composer's outer edge to the nearest ink. `top` is to the first row of the
 * text, `text` and `glyph` to the first column of the text and of the first tool, and `bottom` from
 * the lowest row of the tools' glyphs and labels, without the send button, whose filled circle is
 * measured on its own. Ink is what stands out from the composer's surface at least a third as much
 * as the strongest pixel of its row of text or tools, so neither a soft edge nor a pale fill counts.
 *
 * For tests, which run it in the page with a PNG of the whole viewport (base64) at any device scale,
 * so it uses nothing outside itself.
 */
export async function composerGaps(form: Element, png: string) {
  const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("No canvas to read the screenshot with");
  pen.drawImage(image, 0, 0);
  const scale = image.width / window.innerWidth;
  const box = form.getBoundingClientRect();
  const [x, y] = [Math.round(box.left * scale), Math.round(box.top * scale)];
  const width = Math.round(box.right * scale) - x;
  const height = Math.round(box.bottom * scale) - y;
  const { data } = pen.getImageData(x, y, width, height);
  // The surface, where nothing is ever drawn: halfway along, just inside the top edge.
  const surface = (Math.round(4 * scale) * width + (width >> 1)) * 4;
  const radius = parseFloat(getComputedStyle(form).borderTopLeftRadius) * scale;
  const edge = 2 * scale;
  // A filled tool (the API key pill) is a shape of its own, as the send button is, and not ink.
  const fills = [...form.querySelectorAll("button")]
    .filter(
      (button) =>
        !/^transparent$|^rgba\(.*, 0\)$|\/ 0\)$/.test(getComputedStyle(button).backgroundColor),
    )
    .map((button) => button.getBoundingClientRect())
    .map((rect) => [(rect.left * scale - x) | 0, Math.ceil(rect.right * scale) - x] as const);
  /** How far a pixel stands out from the surface; nothing outside the composer's own edge does. */
  const contrast = (column: number, row: number) => {
    const dx = Math.max(radius - column - 0.5, column + 0.5 - (width - radius), 0);
    const dy = Math.max(radius - row - 0.5, row + 0.5 - (height - radius), 0);
    if (Math.hypot(dx, dy) > radius - edge) return 0;
    const at = (row * width + column) * 4;
    return Math.max(
      ...[0, 1, 2].map((part) => Math.abs((data[at + part] ?? 0) - (data[surface + part] ?? 0))),
    );
  };
  const filledTool = (column: number) => fills.some(([from, to]) => column >= from && column < to);
  const faint = 4;
  const strongest = (left: number, right: number, top: number, bottom: number) => {
    let most = 0;
    for (let row = top; row < bottom; row++)
      for (let column = left; column < right; column++)
        most = Math.max(most, contrast(column, row));
    return most;
  };
  const ink = (left: number, right: number, top: number, bottom: number, least: number) => {
    const found = { left: right, right: left, top: bottom, bottom: top };
    for (let row = top; row < bottom; row++)
      for (let column = left; column < right; column++)
        if (contrast(column, row) >= least && !(least > faint && filledTool(column))) {
          found.left = Math.min(found.left, column);
          found.right = Math.max(found.right, column + 1);
          found.top = Math.min(found.top, row);
          found.bottom = Math.max(found.bottom, row + 1);
        }
    if (found.right <= found.left) throw new Error("No ink to measure");
    return found;
  };
  // The send button: the last thing on the row, a solid circle even where it is faint (disabled).
  const filled = (column: number) =>
    strongest(column, column + 1, height - Math.round(40 * scale), height) >= faint;
  let sendEnd = width;
  while (sendEnd > 0 && !filled(sendEnd - 1)) sendEnd--;
  let sendStart = sendEnd;
  while (sendStart > 0 && filled(sendStart - 1)) sendStart--;
  const send = ink(sendStart, sendEnd, height - Math.round(40 * scale), height, faint);
  // The text and the tools are apart by the row of pixels where the send button starts.
  const third = (top: number, bottom: number) => strongest(0, sendStart, top, bottom) / 3;
  const text = ink(0, sendStart, 0, send.top, third(0, send.top));
  const tools = ink(0, sendStart, send.top, height, third(send.top, height));
  const css = (value: number) => Math.round((value / scale) * 10) / 10;
  return {
    top: css(text.top),
    text: css(text.left),
    glyph: css(tools.left),
    bottom: css(height - tools.bottom),
    /** The text's lowest ink to the tools' highest. */
    between: css(tools.top - text.bottom),
    sendRight: css(width - send.right),
    sendBottom: css(height - send.bottom),
    height: css(height),
  };
}
