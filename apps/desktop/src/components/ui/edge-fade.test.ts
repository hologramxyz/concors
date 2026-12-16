import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { primitive } from "@/design-system/tokens";
import { EDGE_FADE } from "./edge-fade";

const src = fileURLToPath(new URL("../..", import.meta.url));
const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(css|tsx?)$/.test(file) && !/\.(test|stories)\.|design-system\//.test(file))
  .map((file) => ({ file, text: readFileSync(join(src, file), "utf8") }));
/** Each rule of a stylesheet, without its comments: its selector and what it declares. */
const rules = (css: string) =>
  [...css.replace(/\/\*[^]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((rule) => ({
    selector: rule[1]?.trim() ?? "",
    body: rule[2] ?? "",
  }));

it("has the two token lengths", () => {
  expect(EDGE_FADE).toEqual({
    small: parseInt(primitive.size["edge-fade-small"]),
    large: parseInt(primitive.size["edge-fade-large"]),
  });
});

it("is the only fade or edge blur in the app's CSS, the phone's included", () => {
  const strays: string[] = [];
  for (const { file, text } of files.filter(({ file }) => file.endsWith(".css")))
    for (const { selector, body } of rules(text)) {
      if (selector.includes(".ds-edge-fade")) {
        // Its own blurs and curve are the tokens.
        expect(body, selector).not.toMatch(/blur\(\s*\d|rgb\(0 0 0 \/ [\d.]/);
        continue;
      }
      // The split line's own ends; not a scroll area.
      if (selector.includes(".pane-resize-handle")) continue;
      if (/mask(-image)?:(?!\s*none)/.test(body)) strays.push(`${file}: ${selector}`);
      // A wash painted over content: a gradient from a colour to nothing. The loading bar's shine
      // and the scrim that keeps a title readable over a full-screen photo are not scroll edges.
      if (
        /gradient\([^;]*(transparent|#0{8}|#0000\b)/.test(body) &&
        !/startup-shimmer|image-viewer-header|workspace-badge-surface/.test(selector)
      )
        strays.push(`${file}: ${selector}`);
    }
  expect(strays).toEqual([]);
});

it("is the only mask or edge gradient in the app's components", () => {
  const strays = files
    .filter(({ file, text }) => {
      if (!file.endsWith(".tsx")) return false;
      return /maskImage|\[mask|\bmask-(?:t|b|l|r|x|y|linear|image)-|bg-(?:gradient|linear)-to|WebkitMask/.test(
        text,
      );
    })
    .map(({ file }) => file);
  expect(strays).toEqual([]);
});
