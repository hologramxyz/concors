import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef } from "react";
import { expect, waitFor, within } from "storybook/test";
import { EdgeFade } from "@/components/ui/edge-fade";
import { BotBubble } from "@/team/bot-bubbles";
import { AgentMarkdown } from "./markdown";

/** What a reply's Markdown looks like in a chat's own column and scroller, plain and in a bubble. */
const meta: Meta = { title: "Agents/Markdown", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

function Chat({ children, bubble }: { children: string; bubble?: string }) {
  const scroll = useRef<HTMLDivElement>(null);
  return (
    <div className="flex h-screen flex-col bg-background">
      <EdgeFade scroller={scroll} size="large" className="flex-1 bg-background">
        <div
          ref={scroll}
          role="log"
          aria-label="Chat"
          tabIndex={0}
          className="chat-scroll min-h-0 flex-1 overflow-y-auto px-ds-6 pt-4 pb-6"
        >
          <div className="mx-auto max-w-chat space-y-5">
            <AgentMarkdown>{children}</AgentMarkdown>
            {bubble && (
              <BotBubble>
                <AgentMarkdown>{bubble}</AgentMarkdown>
              </BotBubble>
            )}
          </div>
        </div>
      </EdgeFade>
    </div>
  );
}

const SENTENCES = `| Area | What changed | What to check |
| --- | --- | --- |
| Onboarding | The checklist now opens on the first project and remembers which steps are done. | Start with a new account and close the window half-way through. |
| Billing | Receipts are sent once the payment has settled, not when it is started. | Pay with a card that needs a second confirmation. |
| Search | Results from closed chats are listed last, with the date they were closed. | Search for a word that is only in a closed chat, \`id\` included. |`;

const WIDE = `| Region | January | February | March | April | May | June | Responsible |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Northern-Territories | €1,204,331.00 | €1,310,002.00 | €1,298,114.00 | €1,377,920.00 | €1,401,556.00 | €1,455,018.00 | infrastructure |
| Southern-Territories | €984,220.00 | €1,002,418.00 | €1,050,771.00 | €1,066,309.00 | €1,120,945.00 | €1,131,207.00 | infrastructure |`;

const boxes = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(".chat-table")];
const spare = (box: HTMLElement) => box.scrollWidth - box.clientWidth;

export const Tables: Story = {
  render: () => <Chat bubble={SENTENCES}>{SENTENCES}</Chat>,
  play: async ({ canvasElement }) => {
    for (const box of boxes(canvasElement)) await expect(spare(box)).toBe(0);
    const head = canvasElement.querySelector("th");
    const cell = canvasElement.querySelector("td");
    if (!head || !cell) throw new Error("A table with a header");
    await expect(getComputedStyle(head).color).toBe(getComputedStyle(cell).color);
    // Short code stays on its line, however narrow its column.
    const code = canvasElement.querySelector("td code");
    await expect(code?.getClientRects().length).toBe(1);
  },
};

/** Eight columns of figures cannot fold to fit, so this one scrolls in its own box. */
export const WideTable: Story = {
  // Chromium lets the arrow keys scroll a box like this without a tab stop of its own.
  parameters: {
    a11y: { config: { rules: [{ id: "scrollable-region-focusable", enabled: false }] } },
  },
  render: () => <Chat>{WIDE}</Chat>,
  play: async ({ canvasElement }) => {
    const [box] = boxes(canvasElement);
    if (!box) throw new Error("A table");
    await expect(spare(box)).toBeGreaterThan(0);
    await expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  },
};

const LONG = `The whole file:

\`\`\`typescript
${Array.from({ length: 50 }, (_, line) => `export const step${line + 1} = { order: ${line + 1}, done: false };`).join("\n")}
\`\`\`

${Array.from({ length: 12 }, (_, line) => `Paragraph ${line + 1} after the code.`).join("\n\n")}`;

/** Half-way through a long block its header is still there, below the fade; past it, it is gone. */
export const LongCode: Story = {
  render: () => <Chat bubble={LONG}>{LONG}</Chat>,
  play: async ({ canvasElement }) => {
    const log = within(canvasElement).getByRole("log");
    const top = log.getBoundingClientRect().top;
    // With nothing scrolled the header is where it belongs, not pushed onto the first lines.
    for (const header of canvasElement.querySelectorAll("[data-code-header]")) {
      const above = header.parentElement?.getBoundingClientRect().top ?? 0;
      await expect(header.getBoundingClientRect().top - above).toBe(1);
    }
    for (const header of canvasElement.querySelectorAll<HTMLElement>("[data-code-header]")) {
      const block = header.parentElement;
      if (!block) throw new Error("A header in its block");
      const start = block.getBoundingClientRect().top - top + log.scrollTop;
      log.scrollTop = start + block.offsetHeight / 2;
      await waitFor(async () => {
        const at = header.getBoundingClientRect().top - top;
        await expect(Math.abs(at - 48)).toBeLessThan(2);
      });
      const copy = within(header).getByRole("button", { name: "Copy code" });
      const { left, top: y, width, height } = copy.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, y + height / 2);
      await expect(copy.contains(hit)).toBe(true);
      log.scrollTop = start + block.offsetHeight + 8;
      await waitFor(async () => {
        await expect(header.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          block.getBoundingClientRect().bottom,
        );
      });
    }
    const first = canvasElement.querySelector<HTMLElement>("[data-panel]");
    if (!first) throw new Error("A code block");
    log.scrollTop =
      first.getBoundingClientRect().top - top + log.scrollTop + first.offsetHeight / 2;
  },
};

const QUOTE = `The ticket says:

> The export stops at the first empty row.
>
> 1. Open **Reports**.
> 2. Press Export.
>
> > It worked last week.

So the empty row is the place to look.`;

export const Quote: Story = {
  render: () => <Chat bubble={QUOTE}>{QUOTE}</Chat>,
  play: async ({ canvasElement }) => {
    const quote = canvasElement.querySelector("blockquote");
    if (!quote?.parentElement) throw new Error("A quote");
    const style = getComputedStyle(quote);
    await expect(style.borderLeftWidth).toBe("2px");
    await expect(style.borderLeftColor).not.toMatch(/, 0\)$|transparent/);
    await expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await expect(style.color).toBe(getComputedStyle(quote.parentElement).color);
    await expect(within(canvasElement).queryByRole("button")).toBeNull();
  },
};

const DIFF = `\`\`\`diff
--- a/src/export.ts
+++ b/src/export.ts
@@ -4,5 +4,5 @@
 for (const row of rows) {
-  if (!row.length) break;
+  if (!row.length) continue;
   write(row);
 }
\`\`\``;

export const DiffColours: Story = {
  render: () => <Chat bubble={DIFF}>{DIFF}</Chat>,
  play: async ({ canvasElement }) => {
    const [added] = await within(canvasElement).findAllByText("+ if (!row.length) continue;");
    const [removed] = await within(canvasElement).findAllByText("- if (!row.length) break;");
    const [name] = await within(canvasElement).findAllByText("+++ b/src/export.ts");
    if (!added || !removed || !name) throw new Error("A diff's lines");
    const fill = (line: HTMLElement) => getComputedStyle(line).backgroundColor;
    await expect(fill(added)).not.toBe(fill(removed));
    await expect(fill(name)).toBe("rgba(0, 0, 0, 0)");
  },
};

const LANGUAGES = [
  ["typescript", "const total: number = 3;"],
  ["tsx", "<Total value={3} />"],
  ["json", '{ "total": 3 }'],
  ["bash", "pnpm test"],
  ["python", "total = 3"],
]
  .map(([language, code]) => `\`\`\`${language}\n${code}\n\`\`\``)
  .join("\n\n");

export const LanguageLabels: Story = {
  render: () => <Chat>{LANGUAGES}</Chat>,
  play: async ({ canvasElement }) => {
    const labels = [...canvasElement.querySelectorAll("[data-code-header] > span:first-child")];
    await expect(labels.map((label) => label.textContent)).toEqual([
      "TypeScript",
      "TSX",
      "JSON",
      "Bash",
      "Python",
    ]);
  },
};

/** A link whose address is still arriving reads as its label; the finished one before it is a link. */
export const StreamingLink: Story = {
  render: () => (
    <div className="bg-background p-ds-6">
      <div className="mx-auto max-w-chat">
        <AgentMarkdown writing>
          {
            "The export is described in [the reports guide](https://example.com/reports), and the empty rows in [the notes on importing](https://example.com/imp"
          }
        </AgentMarkdown>
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getAllByRole("link")).toHaveLength(1);
    await expect(page.getByRole("link", { name: "the reports guide" })).toBeVisible();
    await expect(canvasElement.textContent).toBe(
      "The export is described in the reports guide, and the empty rows in the notes on importing",
    );
  },
};
