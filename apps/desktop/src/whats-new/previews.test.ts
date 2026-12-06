import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HighlightPreview } from "./previews";
import { UpdatedToast } from "./walkthrough";

describe("release walkthrough components", () => {
  it("renders the bundled split panes, Supervisor, and collapsible tool preview", () => {
    const render = (demo: string) =>
      renderToStaticMarkup(createElement(HighlightPreview, { demo, title: "Feature" }));
    expect(render("split-panes")).toContain("Agent chat");
    expect(render("split-panes")).toContain("pnpm test");
    expect(render("supervisor")).toContain("Needs input");
    expect(render("quiet-steps")).toContain('aria-expanded="false"');
    expect(render("quiet-steps")).toContain("Worked for 3s");
  });

  it("renders the highlight title for previews this client does not know", () => {
    expect(
      renderToStaticMarkup(
        createElement(HighlightPreview, { demo: "future", title: "New feature" }),
      ),
    ).toContain("New feature");
  });

  it("provides both a replay action and a labelled toast dismiss action", () => {
    const noop = () => undefined;
    const html = renderToStaticMarkup(
      createElement(UpdatedToast, { version: "0.20.11", onOpen: noop, onDismiss: noop }),
    );
    expect(html).toContain("Updated to v0.20.11");
    expect(html).toContain("What’s new");
    expect(html).toContain('aria-label="Dismiss update notification"');
  });
});
