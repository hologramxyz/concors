import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { AgentMarkdown } from "@/agents/markdown";
import { AvatarStack, BotAvatar, PersonAvatar } from "@/team/avatars";
import { Button } from "./button";
import { Table, TableCell, TableHead } from "./table";

const meta: Meta = {
  title: "UI/Avatars, code, tables and links",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="flex w-[640px] flex-col gap-ds-4 bg-surface p-ds-4 text-ui text-fg-primary">
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

const SIZES = [20, 24, 36, 56, 64] as const;

/** People and bots at every size the app draws them, and a stack of people. */
export const Avatars: Story = {
  render: () => (
    <>
      <div className="flex items-end gap-ds-3" data-row="person">
        {SIZES.map((size) => (
          <PersonAvatar key={size} id="sam" name="Sam Okafor" size={size} />
        ))}
      </div>
      <div className="flex items-end gap-ds-3" data-row="bot">
        {SIZES.map((size) => (
          <BotAvatar key={size} name="scout" size={size} />
        ))}
      </div>
      <AvatarStack>
        <PersonAvatar id="riley" name="Riley Park" size={20} />
        <PersonAvatar id="sam" name="Sam Okafor" size={20} />
        <PersonAvatar id="ana" name="Ana Lima" size={20} />
      </AvatarStack>
    </>
  ),
  play: async ({ canvasElement }) => {
    const bots = canvasElement.querySelectorAll<HTMLElement>("[data-row=bot] [data-bot-avatar]");
    await expect([...bots].map((bot) => bot.getBoundingClientRect().width)).toEqual([...SIZES]);
  },
};

/** A code block as the chat draws it: mono 12px on a raised fill, with its copy button. */
export const CodeBlock: Story = {
  render: () => (
    <AgentMarkdown>
      {"To try the checklist locally:\n\n```sh\npnpm --filter @concors/desktop dev\n```"}
    </AgentMarkdown>
  ),
  play: async ({ canvasElement }) => {
    const code = canvasElement.querySelector("pre code, pre");
    await expect(code).not.toBeNull();
    await expect(getComputedStyle(code as HTMLElement).fontFamily).toContain("Geist Mono");
  },
};

/** A table: 1px lines between rows (one of the kept lines), meta headers, figures right-aligned. */
export const Tables: Story = {
  render: () => (
    <Table>
      <thead>
        <tr>
          <TableHead>Model</TableHead>
          <TableHead className="text-right">Turns</TableHead>
          <TableHead className="text-right">Credits</TableHead>
        </tr>
      </thead>
      <tbody>
        {[
          ["gpt-5", 41, "6.25"],
          ["claude-fable-5.2", 12, "2.10"],
          ["deepseek-v4.1-flash", 88, "0.94"],
        ].map(([model, turns, credits]) => (
          <tr key={String(model)}>
            <TableCell>{model}</TableCell>
            <TableCell numeric>{turns}</TableCell>
            <TableCell numeric>{credits}</TableCell>
          </tr>
        ))}
      </tbody>
    </Table>
  ),
  play: async ({ canvasElement }) => {
    const cell = canvasElement.querySelector("td");
    await expect(getComputedStyle(cell as HTMLElement).borderBottomWidth).toBe("1px");
  },
};

/** Links: in text (underlined, as the chat draws them) and as a link button. */
export const Links: Story = {
  render: () => (
    <>
      <AgentMarkdown>
        {"Read the [release notes](https://example.com/notes) before you update."}
      </AgentMarkdown>
      <div>
        <Button variant="link" size="sm">
          View details
        </Button>
      </div>
    </>
  ),
  play: async ({ canvas }) => {
    const link = canvas.getByRole("link", { name: "release notes" });
    await expect(getComputedStyle(link).textDecorationLine).toContain("underline");
  },
};

/** A narrow reply still shows all three columns, and scrolling code keeps its controls. */
export const ChatFormatting: Story = {
  render: () => (
    <div
      className="max-h-64 overflow-y-auto"
      data-example-scroll
      tabIndex={0}
      role="region"
      aria-label="Example reply"
    >
      <AgentMarkdown>
        {[
          "| Option | What it does | Effect on requests |",
          "| --- | --- | --- |",
          "| Debounce | Waits until typing pauses before sending your query. | Skips requests while you type. |",
          "",
          "> Keep the original text.",
          "",
          "```diff",
          "-old",
          "+new",
          "```",
          "",
          "```ts",
          ...Array.from({ length: 24 }, (_, i) => `const value${i} = ${i};`),
          "```",
        ].join("\n")}
      </AgentMarkdown>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const table = canvasElement.querySelector<HTMLElement>(".chat-table");
    if (!table) throw new Error("Missing Markdown table");
    await expect(table.scrollWidth).toBeLessThanOrEqual(table.clientWidth);
    const scroll = canvasElement.querySelector<HTMLElement>("[data-example-scroll]");
    const header = scroll?.querySelectorAll<HTMLElement>("[data-code-header]")[1];
    if (!scroll || !header) throw new Error("Missing scrollable code example");
    scroll.scrollTop = scroll.scrollHeight;
    await expect(header.getBoundingClientRect().top).toBeCloseTo(
      scroll.getBoundingClientRect().top,
      0,
    );
    scroll.scrollTop = 0;
  },
};
