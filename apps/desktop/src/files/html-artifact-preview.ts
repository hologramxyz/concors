import createDOMPurify from "dompurify";

export const HTML_PREVIEW_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";

// Limit URL-bearing attributes to embedded images. The other attributes describe layout.
const layoutAttributes = ["lang", "dir", "width", "height", "colspan", "rowspan", "scope", "open"];

/** Strip navigation as well as scripts. A sandbox alone still lets links replace the frame. */
export function htmlArtifactPreview(data: string): string {
  // Sanitizers retain the last set of removed nodes. Scope that state to this preview.
  const purifier = createDOMPurify(window);
  if (!purifier.isSupported) throw new Error("HTML preview is unavailable on this device.");
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const root = purifier.sanitize(new TextDecoder().decode(bytes), {
    WHOLE_DOCUMENT: true,
    RETURN_DOM: true,
    ALLOWED_TAGS: [
      "html",
      "head",
      "body",
      "title",
      "style",
      "main",
      "header",
      "footer",
      "nav",
      "aside",
      "section",
      "article",
      "div",
      "span",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "p",
      "pre",
      "code",
      "blockquote",
      "a",
      "strong",
      "em",
      "b",
      "i",
      "s",
      "u",
      "small",
      "sub",
      "sup",
      "br",
      "hr",
      "ul",
      "ol",
      "li",
      "dl",
      "dt",
      "dd",
      "table",
      "caption",
      "colgroup",
      "col",
      "thead",
      "tbody",
      "tfoot",
      "tr",
      "th",
      "td",
      "figure",
      "figcaption",
      "img",
      "details",
      "summary",
    ],
    ALLOWED_ATTR: ["id", "class", "style", "title", "alt", "src", ...layoutAttributes],
    ADD_URI_SAFE_ATTR: layoutAttributes,
    ALLOW_DATA_ATTR: false,
    // DOMPurify also permits image data URLs on <img>. The CSP independently limits
    // requests to embedded images and fonts, including anything referenced from CSS.
    ALLOWED_URI_REGEXP: /^data:/i,
  });
  const head = root?.querySelector("head");
  if (!root || !head) throw new Error("The HTML artifact could not be rendered.");
  const charset = root.ownerDocument.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  const policy = root.ownerDocument.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = HTML_PREVIEW_POLICY;
  head.prepend(charset, policy);
  return "<!doctype html>" + root.outerHTML;
}
