import type { Meta, StoryObj } from "@storybook/react-vite";
import { Eye, GitMerge, GitPullRequest, SquareTerminal } from "lucide-react";
import { expect } from "storybook/test";

import { WorkLine, WorkLines } from "./work-line";

const meta: Meta = {
  title: "UI/Work line",
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <div className="w-[560px] bg-surface p-ds-4 text-fg-primary">
        {/* A bot's card above the lines, for the left edge they align with. */}
        <span
          data-card=""
          className="mb-ds-2 inline-flex h-7 items-center rounded-ds-pill bg-fill-control px-ds-3 text-ui"
        >
          Review the checklist pull request
        </span>
        <Story />
      </div>
    ),
  ],
};
export default meta;
type Story = StoryObj;

const action =
  "rounded-ds-sm font-medium text-fg-primary underline decoration-fg-tertiary underline-offset-2";

/** Every state: running, done, couldn't finish, waiting for approval and waiting for a machine. */
export const States: Story = {
  render: () => (
    <WorkLines>
      <WorkLine
        icon={<SquareTerminal />}
        label="Claude session"
        subject="“Checklist”"
        meta="northwind"
        state="Running…"
      />
      <WorkLine
        icon={<Eye />}
        label="Claude review of"
        subject="northwind/app #412"
        state="Done"
        tone="success"
      >
        <button type="button" className={action}>
          Result
        </button>
      </WorkLine>
      <WorkLine
        icon={<GitPullRequest />}
        label="Look at"
        subject="northwind/app #412"
        state="Couldn’t finish"
        tone="danger"
      >
        <button type="button" className={action}>
          Retry
        </button>
      </WorkLine>
      <WorkLine
        icon={<GitMerge />}
        label="Merge"
        subject="northwind/app #412"
        state="Waiting for approval"
        tone="attention"
      >
        <button type="button" className={action}>
          Confirm merge
        </button>
      </WorkLine>
      <WorkLine
        icon={<GitPullRequest />}
        label="Look at"
        subject="northwind/site #88"
        state="Waiting for the machine you asked from"
      />
    </WorkLines>
  ),
  play: async ({ canvasElement }) => {
    const card = canvasElement.querySelector<HTMLElement>("[data-card]");
    const lines = [...canvasElement.querySelectorAll<HTMLElement>("[data-work-line]")];
    await expect(lines).toHaveLength(5);
    for (const line of lines) {
      const icon = line.querySelector<HTMLElement>("[data-work-icon]");
      const svg = icon?.querySelector("svg");
      const box = icon?.getBoundingClientRect();
      // The 16 slot at the cards' left edge, the 14 icon in it, 8 to the text, 20 tall.
      await expect(box?.left).toBe(card?.getBoundingClientRect().left);
      await expect(box?.width).toBe(16);
      await expect(svg?.getBoundingClientRect().width).toBe(14);
      await expect(line.getBoundingClientRect().height).toBe(20);
      const text = icon?.nextElementSibling?.getBoundingClientRect();
      await expect((text?.left ?? 0) - (box?.right ?? 0)).toBe(8);
    }
    // 4 between lines.
    for (let i = 1; i < lines.length; i++)
      await expect(
        Math.round(
          (lines[i]?.getBoundingClientRect().top ?? 0) -
            (lines[i - 1]?.getBoundingClientRect().bottom ?? 0),
        ),
      ).toBe(4);
    // The label secondary, its subject primary, the state 12px; yellow only for approval.
    const pills = canvasElement.querySelectorAll(".bg-attention");
    await expect(pills).toHaveLength(1);
    await expect(pills[0]?.textContent).toBe("Waiting for approval");
    await expect((pills[0] as HTMLElement).getBoundingClientRect().height).toBe(20);
    await expect(canvasElement.textContent).not.toContain("·");
  },
};
