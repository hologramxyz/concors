import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HighlightPreview } from "./previews";
import { UpdatedToast, Walkthrough } from "./walkthrough";

describe("release walkthrough components", () => {
  it("renders the bundled split panes and collapsible tool preview", () => {
    const render = (demo: string) =>
      renderToStaticMarkup(createElement(HighlightPreview, { demo }));
    expect(render("split-panes")).toContain("Agent chat");
    expect(render("split-panes")).toContain("pnpm test");
    expect(render("quiet-steps")).toContain('aria-expanded="false"');
    expect(render("quiet-steps")).toContain("Worked for 3s");
  });

  it.each([undefined, "future"])("omits the preview stage for demo %s", (demo) => {
    expect(renderToStaticMarkup(createElement(HighlightPreview, { demo }))).toBe("");
  });

  it("provides both a replay action and a labelled toast dismiss action when highlights exist", () => {
    const noop = () => undefined;
    const html = renderToStaticMarkup(
      createElement(UpdatedToast, { version: "0.20.11", onOpen: noop, onDismiss: noop }),
    );
    expect(html).toContain("Updated to v0.20.11");
    expect(html).toContain("What’s new");
    expect(html).toContain('aria-label="Dismiss update notification"');
  });

  it("omits the What’s new button on the toast when onOpen is omitted", () => {
    const noop = () => undefined;
    const html = renderToStaticMarkup(
      createElement(UpdatedToast, { version: "0.20.12", onDismiss: noop }),
    );
    expect(html).toContain("Updated to v0.20.12");
    expect(html).not.toContain("What’s new");
    expect(html).toContain('aria-label="Dismiss update notification"');
  });

  it("renders nothing for Walkthrough when there are no highlights", () => {
    const noop = () => undefined;
    const html = renderToStaticMarkup(
      createElement(Walkthrough, {
        version: "0.20.12",
        cards: [],
        onClose: noop,
        returnFocus: () => null,
      }),
    );
    expect(html).toBe("");
  });
});
