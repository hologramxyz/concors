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

/**
 * Text drawn in its own colour (links, code and highlighted code) does not fade: in a highlight it
 * could only take the body colour and snap back to its own at the end, a worse flicker than none.
 */
const OWN_COLOUR = "a, code, pre, kbd";

/** The text nodes under `root` with where each starts in its text, and whether it may fade. */
function textNodes(root: HTMLElement) {
  const nodes: { node: Text; start: number; fades: boolean }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    nodes.push({ node: text, start: offset, fades: !text.parentElement?.closest(OWN_COLOUR) });
    offset += text.data.length;
  }
  return nodes;
}

/** The ranges of characters `start` to `end`, one in each text node they cross that may fade. */
function rangesOf(
  nodes: { node: Text; start: number; fades: boolean }[],
  start: number,
  end: number,
) {
  const ranges: Range[] = [];
  for (const { node, start: from, fades } of nodes) {
    const to = from + node.data.length;
    if (!fades || to <= start || from >= end) continue;
    const range = new Range();
    range.setStart(node, Math.max(0, start - from));
    range.setEnd(node, Math.min(node.data.length, end - from));
    if (!range.collapsed) ranges.push(range);
  }
  return ranges;
}

/**
 * Where the text shown before ends in the text now, and how far what followed moved, when the new
 * text is not just the old with more on the end (markdown dropped a `*` as it closed emphasis).
 * Found by the old text's last few characters after the change; null when they are gone.
 */
export function shiftOf(before: string, now: string) {
  let common = 0;
  while (common < before.length && before[common] === now[common]) common++;
  if (common === before.length) return { common, end: before.length };
  // Past the first character that differs, which is the one that changed.
  const tail = before.slice(Math.max(common + 1, before.length - 12));
  const found = now.indexOf(tail, common);
  return found < 0 ? null : { common, end: found + tail.length };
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
      if (level === null) continue;
      for (const range of rangesOf(nodes, chunk.start, chunk.end)) all[level]?.add(range);
    }
  }
  request = fading.size ? requestAnimationFrame(paint) : 0;
}

/**
 * Fades in what `text` adds to `root` from one render to the next. Only growth fades: text that
 * changed in place (markdown closing a `**`) shows as it is, since dimming it would flicker words
 * the reader already has, and the runs still fading after it move with it.
 */
export function useFreshText(root: RefObject<HTMLElement | null>, text: string, enabled = true) {
  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const now = element.textContent;
    const before = shown.current;
    shown.current = now;
    if (before === null || now === before || !enabled) return;
    if (reducedMotion() || !freshTextSupported()) return;
    const shift = shiftOf(before, now);
    const moved = shift ? shift.end - before.length : 0;
    // Runs still fading after the change move with what moved; with no way to tell, they finish.
    const chunks = (fading.get(element) ?? []).flatMap((chunk) =>
      !shift && chunk.end > 0
        ? []
        : shift && chunk.start >= shift.common
          ? [{ ...chunk, start: chunk.start + moved, end: chunk.end + moved }]
          : [chunk],
    );
    const at = performance.now();
    if (shift && now.length > shift.end) chunks.push({ start: shift.end, end: now.length, at });
    if (chunks.length) fading.set(element, chunks);
    else fading.delete(element);
    // Before this frame paints, so the new words are never drawn at full first.
    cancelAnimationFrame(request);
    paint(at);
  }, [root, text, enabled]);
}
