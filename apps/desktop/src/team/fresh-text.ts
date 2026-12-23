import { useLayoutEffect, useRef, type RefObject } from "react";
import { duration, outCurve, reducedMotion } from "@/lib/motion";

/**
 * Text that has just streamed into a reply fades in from dim to full, and text already shown never
 * changes. It paints over the words with the CSS Custom Highlight API, so the markdown React draws
 * is never touched or split: a chunk is a run of characters, counted through the reply's text, and
 * its ranges are rebuilt from those counts each frame, which survives markdown re-rendering the
 * nodes under it.
 *
 * The fade steps through FRESH_LEVELS highlights, each a little less dim, on the `out` curve over
 * `base`. Without the API (an older webview), or with reduced motion, text simply appears.
 *
 * The levels' rules are added here, not in styles.css: the CSS minifier does not know
 * `::highlight()` and warns on every one. Each mixes the body colour toward nothing; not
 * currentColor, which in a highlight neither engine resolves to the text's own colour.
 *
 * What a reply first mounts with counts as shown: the bubble's own arrival fades it.
 */
export const FRESH_LEVELS = 8;

interface Chunk {
  start: number;
  end: number;
  at: number;
}

const fading = new Map<HTMLElement, Chunk[]>();
let levels: Highlight[] | undefined;
let request = 0;

export function freshTextSupported() {
  return typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight === "function";
}

function highlights() {
  if (!levels) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      Array.from(
        { length: FRESH_LEVELS },
        (_, level) =>
          `::highlight(fresh-text-${level}) { color: color-mix(in oklab, var(--ds-text-primary) ${Math.round(((level + 1) * 100) / (FRESH_LEVELS + 1))}%, transparent); }`,
      ).join("\n"),
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    levels = Array.from({ length: FRESH_LEVELS }, (_, level) => {
      const highlight = new Highlight();
      CSS.highlights.set(`fresh-text-${level}`, highlight);
      return highlight;
    });
  }
  return levels;
}

/** Which highlight a chunk `elapsed` milliseconds old is in, or null once it is at full. */
export function freshLevel(elapsed: number, length: number) {
  if (elapsed >= length) return null;
  const level = Math.floor(outCurve(Math.max(0, elapsed) / length) * FRESH_LEVELS);
  return level >= FRESH_LEVELS ? null : level;
}

/** The text nodes under `root` with where each starts in its text. */
function textNodes(root: HTMLElement) {
  const nodes: { node: Text; start: number }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    nodes.push({ node: text, start: offset });
    offset += text.data.length;
  }
  return nodes;
}

function rangeOf(nodes: { node: Text; start: number }[], start: number, end: number) {
  const first = nodes.findLast((n) => n.start <= start);
  const last = nodes.findLast((n) => n.start < end);
  if (!first || !last) return null;
  const range = new Range();
  range.setStart(first.node, Math.min(start - first.start, first.node.data.length));
  range.setEnd(last.node, Math.min(end - last.start, last.node.data.length));
  return range.collapsed ? null : range;
}

function paint(now: number) {
  const length = duration("base");
  const all = highlights();
  for (const highlight of all) highlight.clear();
  for (const [root, chunks] of fading) {
    const live = root.isConnected
      ? chunks.filter((c) => freshLevel(now - c.at, length) !== null)
      : [];
    if (!live.length) {
      fading.delete(root);
      continue;
    }
    fading.set(root, live);
    const nodes = textNodes(root);
    for (const chunk of live) {
      const level = freshLevel(now - chunk.at, length);
      const range = level === null ? null : rangeOf(nodes, chunk.start, chunk.end);
      if (range && level !== null) all[level]?.add(range);
    }
  }
  request = fading.size ? requestAnimationFrame(paint) : 0;
}

/**
 * Fades in what `text` adds to `root` from one render to the next. Only growth fades: text that
 * changed in place (markdown closing a `**`) shows as it is, since dimming it would flicker words
 * the reader already has.
 */
export function useFreshText(root: RefObject<HTMLElement | null>, text: string, enabled = true) {
  const shown = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const length = element.textContent.length;
    const before = shown.current;
    shown.current = length;
    if (before === null || length <= before || !enabled) return;
    if (reducedMotion() || !freshTextSupported()) return;
    const now = performance.now();
    fading.set(element, [...(fading.get(element) ?? []), { start: before, end: length, at: now }]);
    // Before this frame paints, so the new words are never drawn at full first.
    cancelAnimationFrame(request);
    paint(now);
  }, [root, text, enabled]);
}
