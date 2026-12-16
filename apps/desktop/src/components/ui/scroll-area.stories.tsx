import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor } from "storybook/test";

import { ScrollArea } from "./scroll-area";

const meta: Meta = { title: "UI/Scroll area" };
export default meta;
type Story = StoryObj;

const LINES = [
  "Can someone take the onboarding checklist?",
  "I made a task for it and opened a pull request with a first pass.",
  "pnpm --filter @concors/desktop dev",
  "Looks good, I will review it after lunch.",
  "The empty states audit is on the board too.",
];

/**
 * Scrolled part-way: the lines at the top and bottom edges fade over 12px instead of being cut, and
 * blur progressively over 32px (four layers, 1, 2, 4 and 8px, stronger toward the edge) while
 * content sits under them. With reduced transparency or reduced motion only the fade stays.
 */
export const EdgeFade: Story = {
  render: () => (
    <ScrollArea
      tabIndex={0}
      aria-label="Messages"
      className="h-64 w-96 rounded-ds-lg bg-surface px-4 text-sm"
      ref={(node) => {
        if (node) node.scrollTop = 120;
      }}
    >
      {Array.from({ length: 24 }, (_, index) => {
        const line = LINES[index % LINES.length] ?? "";
        return line.startsWith("pnpm") ? (
          <pre
            key={index}
            className="my-ds-1 rounded-ds-sm bg-fill-control px-ds-2 py-ds-1 font-mono text-xs"
          >
            {line}
          </pre>
        ) : (
          <p key={index} className="py-1">
            {line}
          </p>
        );
      })}
    </ScrollArea>
  ),
  play: async ({ canvasElement }) => {
    const top = canvasElement.querySelector<HTMLElement>("[data-edge-blur=top]");
    const bottom = canvasElement.querySelector<HTMLElement>("[data-edge-blur=bottom]");
    if (!top || !bottom) throw new Error("No edge blur");
    // Part-way down, content sits under both edges, so both blur.
    await waitFor(() => expect(top.hasAttribute("data-shown")).toBe(true));
    await expect(bottom.hasAttribute("data-shown")).toBe(true);
    await expect(top.getBoundingClientRect().height).toBe(32);
    // From the area's very edge, with no gap above it.
    const area = top.parentElement;
    await expect(top.getBoundingClientRect().top).toBe(area?.getBoundingClientRect().top);
    await expect(bottom.getBoundingClientRect().bottom).toBe(area?.getBoundingClientRect().bottom);
    const layers = [...top.querySelectorAll("span")].map(
      (layer) => getComputedStyle(layer).backdropFilter,
    );
    await expect(layers).toEqual(["blur(1px)", "blur(2px)", "blur(4px)", "blur(8px)"]);
  },
};

/** At the top of the list: nothing sits under the top edge, so it does not blur. */
export const AtRest: Story = {
  render: () => (
    <ScrollArea
      tabIndex={0}
      aria-label="Messages"
      className="h-64 w-96 rounded-ds-lg bg-surface px-4 text-sm"
    >
      {Array.from({ length: 24 }, (_, index) => (
        <p key={index} className="py-1">
          {LINES[index % LINES.length]}
        </p>
      ))}
    </ScrollArea>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelector("[data-edge-blur=bottom][data-shown]")).not.toBeNull(),
    );
    await expect(canvasElement.querySelector("[data-edge-blur=top][data-shown]")).toBeNull();
  },
};
