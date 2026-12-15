/**
 * A composer's inner gaps as a person sees them, in CSS pixels from its outer edge: to the top of
 * the text's capital letters, to its first letter and the first tool's glyph, and to the bottom of
 * the tools' 16px icons; and the send button's filled circle from its two edges. For tests, which also run it in the page, so it uses nothing outside
 * itself.
 */
export function composerGaps(form: Element) {
  const box = form.getBoundingClientRect();
  const field = form.querySelector("textarea");
  if (!field) throw new Error("No text box to measure");
  const style = getComputedStyle(field);
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) throw new Error("No canvas to measure text with");
  const bearing = (text: string, font: CSSStyleDeclaration) => {
    pen.font = `${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
    return -pen.measureText(text.trim().charAt(0)).actualBoundingBoxLeft;
  };
  const left = bearing(field.value || field.placeholder, style);
  const capital = pen.measureText("H");
  const text = field.getBoundingClientRect();
  const line = parseFloat(style.lineHeight);
  const content = capital.fontBoundingBoxAscent + capital.fontBoundingBoxDescent;
  const capitalTop =
    text.top +
    parseFloat(style.paddingTop) +
    (line - content) / 2 +
    capital.fontBoundingBoxAscent -
    capital.actualBoundingBoxAscent;
  const tools = [...form.querySelectorAll("button")].filter(
    (button) => button.getClientRects().length && button.getBoundingClientRect().top >= text.bottom,
  );
  const [first, send] = [tools[0], tools.at(-1)];
  if (!first || !send) throw new Error("No tools to measure");
  const icon = tools.map((tool) => tool.querySelector("svg, img")).find(Boolean);
  // What is drawn first in the first tool: an icon's strokes (half their 1.5px line outside the
  // path), a logo, or a word.
  const glyph = first.querySelector("svg, img");
  let glyphLeft: number;
  if (glyph instanceof SVGElement)
    glyphLeft =
      Math.min(...[...glyph.querySelectorAll("*")].map((el) => el.getBoundingClientRect().left)) -
      (getComputedStyle(glyph).stroke === "none" ? 0 : 0.75);
  else if (glyph) glyphLeft = glyph.getBoundingClientRect().left;
  else {
    const words = document.createRange();
    words.selectNodeContents(first);
    glyphLeft =
      words.getBoundingClientRect().left + bearing(first.textContent, getComputedStyle(first));
  }
  const circle = send.getBoundingClientRect();
  const icons = (icon ?? send).getBoundingClientRect();
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    top: round(capitalTop - box.top),
    text: round(text.left + left - box.left),
    glyph: round(glyphLeft - box.left),
    bottom: round(box.bottom - icons.bottom),
    sendRight: round(box.right - circle.right),
    sendBottom: round(box.bottom - circle.bottom),
    /** The text's line to the tools' 16px icons. */
    between: round(icons.top - text.bottom),
    height: round(box.height),
  };
}
