import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import { TooltipProvider } from "@/components/ui/tooltip";
import { FileLinkContext } from "@/files/context";
import { MessageAttachments } from "./attachment-preview";
import { AgentMarkdown } from "./markdown";

const item: AgentItem = {
  id: "reply",
  sessionId: "00000000-0000-4000-8000-000000000001",
  turnId: "turn",
  position: 1,
  revision: 0,
  kind: "assistant",
  title: "Codex",
  text: "",
  detail: "",
  status: "completed",
  createdAt: "2026-12-21T00:00:00.000Z",
};

const renderReply = (children: string) =>
  renderToStaticMarkup(
    createElement(TooltipProvider, null, createElement(AgentMarkdown, { item, children })),
  );

describe("browser-complete markers in agent replies", () => {
  it("hides standalone markers without removing surrounding prose", () => {
    const text = [
      "Checked the app.",
      '::browser-complete{title="Checked development app startup"}',
      "The page loaded.",
      "",
      '::browser-complete{title="Found a startup delay"}',
    ].join("\n");
    const html = renderReply(text);

    expect(html).not.toContain("browser-complete");
    expect(html).toContain("Checked the app.");
    expect(html).toContain("The page loaded.");
  });

  it("keeps inline and fenced code, including a marker on its own line within a code span", () => {
    const text = [
      'Example: `::browser-complete{title="Inline"}`.',
      "",
      "A multiline `example:",
      '::browser-complete{title="Multiline"}',
      "end`.",
      "",
      "```",
      '::browser-complete{title="Fenced"}',
      "```",
      "",
      '::browser-complete{title="Hidden"}',
    ].join("\n");
    const html = renderReply(text);

    expect(html).toContain("<code>::browser-complete{title=&quot;Inline&quot;}</code>");
    expect(html).toContain(
      "<code>example: ::browser-complete{title=&quot;Multiline&quot;} end</code>",
    );
    expect(html).toContain("<code>::browser-complete{title=&quot;Fenced&quot;}");
    expect(html).not.toContain("Hidden");
  });

  it("hides a flush-left marker parsed as part of the preceding list item", () => {
    const html = renderReply(
      ["- Checked the app.", '::browser-complete{title="Found a startup delay"}'].join("\n"),
    );

    expect(html).toContain("<li>Checked the app.</li>");
    expect(html).not.toContain("browser-complete");
  });

  it.each([
    ["nested list", "- First\n  - Before", "    "],
    ["ordered list", "10. Before", "    "],
    ["tab-indented list", "- Before", "\t"],
  ])("hides markers in %s continuations", (_, start, indent) => {
    const marker = '::browser-complete{title="Checked"}';
    const html = renderReply([start, indent + marker, indent + "After"].join("\n"));

    expect(html).not.toContain("browser-complete");
    expect(html).toContain("<li>Before\nAfter</li>");
  });

  it("keeps markers in indented code and quoted code blocks", () => {
    const marker = '::browser-complete{title="Example"}';
    const html = renderReply(["    " + marker, "", "> ~~~", "> " + marker, "> ~~~"].join("\n"));

    expect(html.match(/<code>::browser-complete/g)).toHaveLength(2);
  });

  it("hides a marker parsed as a setext heading and keeps the thematic break", () => {
    const html = renderReply(
      ['::browser-complete{title="Found a startup delay"}', "---", "", "The page loaded."].join(
        "\n",
      ),
    );

    expect(html).not.toContain("browser-complete");
    expect(html).toContain("<hr/>");
    expect(html).toContain("<p>The page loaded.</p>");
  });

  it("keeps a quoted thematic break in the same quote without turning earlier text into a heading", () => {
    const html = renderReply(
      ["> Before", '> ::browser-complete{title="Checked"}', "> ---"].join("\n"),
    );

    expect(html.match(/<blockquote>/g)).toHaveLength(1);
    expect(html).toContain("<p>Before</p>");
    expect(html).toContain("<hr/>");
    expect(html).not.toContain("browser-complete");
  });

  it.each(["", "> "])("keeps one quote paragraph when the marker prefix is %j", (prefix) => {
    const html = renderReply(
      [
        "> Check the **first** step.",
        prefix + '::browser-complete{title="Found a startup delay"}',
        "> Then check the second step.",
      ].join("\n"),
    );

    expect(html.match(/<blockquote>/g)).toHaveLength(1);
    expect(html).toContain(
      "<p>Check the <strong>first</strong> step.\nThen check the second step.</p>",
    );
  });

  it("does not filter other markdown surfaces or snippets in the middle of prose", () => {
    const marker = '::browser-complete{title="Preserved"}';
    expect(renderToStaticMarkup(createElement(AgentMarkdown, { children: marker }))).toContain(
      "browser-complete",
    );
    expect(renderReply(`Explain ${marker} here.`)).toContain("browser-complete");
  });
});

it("opens an agent's HTML attachment directly from a file row and keeps uploads in the dialog", () => {
  const attachments = [{ name: "report.html", mime: "text/html" }];
  const row = (kind: AgentItem["kind"]) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(MessageAttachments, { item: { ...item, kind, attachments } }),
      ),
    );
  expect(row("assistant")).toContain('aria-label="Download report.html"');
  expect(row("assistant")).not.toContain('aria-haspopup="dialog"');
  expect(row("user")).toContain('aria-haspopup="dialog"');
});

it("opens the kept copy of a named file the chat cannot open itself", () => {
  const reply = "Saved /tmp/out/report.md and `notes.md`.";
  // A project whose chat can open neither name: both are outside it.
  const render = (attachments?: AgentItem["attachments"]) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(
          FileLinkContext,
          { value: () => null },
          createElement(AgentMarkdown, { item: { ...item, attachments }, children: reply }),
        ),
      ),
    );
  expect(render()).not.toContain("<button");
  const html = render([
    { name: "report.md", mime: "application/octet-stream", source: "file:/tmp/out/report.md" },
  ]);
  // Kept without a type, it cannot be shown, so its link saves it with no dialog between.
  expect(html).toMatch(
    /<button[^>]*aria-label="Download report\.md"[^>]*>\/tmp\/out\/report\.md<\/button>/,
  );
  expect(html).not.toContain('aria-haspopup="dialog"');
  expect(html).not.toMatch(/<button[^>]*>(<code[^>]*>)?notes\.md/);
});

describe("chat markdown presentation", () => {
  const live = (children: string) =>
    renderToStaticMarkup(
      createElement(
        TooltipProvider,
        null,
        createElement(AgentMarkdown, { item: { ...item, status: "running" }, children }),
      ),
    );
  it("uses readable language labels and preserves signs while tinting only changed lines", () => {
    const html = renderReply(
      [
        "```ts",
        "const a = 1;",
        "```",
        "",
        "```diff",
        "--- a.ts",
        "+++ b.ts",
        "-old",
        "+new",
        "```",
      ].join("\n"),
    );
    expect(html).toContain(">TypeScript<");
    expect(html).toContain(">Diff<");
    expect(html).toContain("<span>--- a.ts");
    expect(html).toContain("<span>+++ b.ts");
    expect(html).toContain('bg-status-danger-bg text-fg-primary">-old');
    expect(html).toContain('bg-status-success-bg text-fg-primary">+new');
  });
  it("keeps partial link labels without exposing unfinished links", () => {
    expect(
      live('::browser-complete{title="Done"}\nSee [the guide](https://example.com/pa'),
    ).toContain("See the guide</p>");
    expect(live("See [the gui")).toContain("See the gui");
    expect(live("See [the guide](https://example.com/pa")).toContain("See the guide</p>");
    expect(live("See [the guide](https://example.com/pa)")).toContain(
      'href="https://example.com/pa"',
    );
    expect(live("See ![image](attachment:in")).toContain("See image</p>");
    expect(live("```md\n[the guide](https://exam")).toContain("[the guide](https://exam");
    expect(renderReply("See [the guide](unfinished")).toContain("[the guide](unfinished");
  });
});
