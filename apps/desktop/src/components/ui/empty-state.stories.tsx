import { Fragment } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { GitPullRequest, Search } from "lucide-react";
import { expect } from "storybook/test";

import { Button } from "./button";
import { EmptyState } from "./empty-state";

const meta: Meta = { title: "UI/Empty state", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const panel = "flex h-[480px] w-[768px] flex-col bg-surface";
const icon = <GitPullRequest aria-hidden="true" />;
const open = <Button size="xl">Open folder</Button>;
const clone = (
  <Button size="xl" variant="ghost">
    Clone repository
  </Button>
);

/** The gaps and sizes every empty state keeps, and its place in the middle of the panel. */
async function check(canvasElement: HTMLElement) {
  await document.fonts.ready;
  const state = canvasElement.querySelector<HTMLElement>('[data-slot="empty-state"]');
  const tile = state?.querySelector<HTMLElement>("[data-empty-tile]");
  const title = state?.querySelector<HTMLElement>("h3");
  const svg = tile?.querySelector("svg");
  if (!state || !tile || !title || !svg) throw new Error("The empty state is incomplete");
  const box = (element: Element) => element.getBoundingClientRect();
  await expect([box(tile).width, box(tile).height, box(svg).width]).toEqual([56, 56, 32]);
  await expect(getComputedStyle(tile).borderTopLeftRadius).toBe("16px");
  await expect(getComputedStyle(title).fontSize).toBe("20px");
  await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
  const gap = (a: Element, b: Element) => Math.round(box(b).top - box(a).bottom);
  await expect(gap(tile, title)).toBe(8);
  const text = state.querySelector("p");
  if (text) {
    await expect(gap(title, text)).toBe(8);
    // One line, in at most about 60 characters.
    await expect(box(text).height).toBe(parseFloat(getComputedStyle(text).lineHeight));
    await expect(text.textContent.length).toBeLessThanOrEqual(60);
  }
  const buttons = [...state.querySelectorAll("button")];
  if (buttons[0]) await expect(gap(text ?? title, buttons[0])).toBe(16);
  for (const button of buttons) {
    await expect(box(button).height).toBe(40);
    await expect(getComputedStyle(button).fontSize).toBe("16px");
  }
  // The second action is beside the first, 8 from it, not under it.
  const [first, second] = buttons;
  if (first && second)
    await expect([box(second).left - box(first).right, box(second).top]).toEqual([
      8,
      box(first).top,
    ]);
  const last = buttons.at(-1) ?? text ?? title;
  const outer = box(state);
  await expect(
    Math.abs(box(tile).top - outer.top - (outer.bottom - box(last).bottom)),
  ).toBeLessThanOrEqual(1);
}

export const TitleOnly: Story = {
  render: () => (
    <div className={panel}>
      <EmptyState icon={<Search aria-hidden="true" />} title="No results" />
    </div>
  ),
  play: ({ canvasElement }) => check(canvasElement),
};

export const WithText: Story = {
  render: () => (
    <div className={panel}>
      <EmptyState
        icon={icon}
        title="No GitHub repositories yet"
        description="Open a repository to see its pull requests."
      />
    </div>
  ),
  play: ({ canvasElement }) => check(canvasElement),
};

export const OneAction: Story = {
  render: () => (
    <div className={panel}>
      <EmptyState icon={icon} title="No GitHub repositories yet" action={open} />
    </div>
  ),
  play: ({ canvasElement }) => check(canvasElement),
};

export const TwoActions: Story = {
  render: () => (
    <div className={panel}>
      <EmptyState
        icon={icon}
        title="No GitHub repositories yet"
        description="Open a repository to see its pull requests."
        action={open}
        secondary={clone}
      />
    </div>
  ),
  play: ({ canvasElement }) => check(canvasElement),
};

/** In a dialog or a menu, the raised surface already: the tile is a fill. */
export const OnRaised: Story = {
  render: () => (
    <div className="flex h-[280px] w-[400px] flex-col bg-surface-raised">
      <EmptyState raised icon={<Search aria-hidden="true" />} title="No matching models" />
    </div>
  ),
  play: ({ canvasElement }) => check(canvasElement),
};

/** The small spaces: one quiet line, in a sidebar section, a board column, a card and a menu. */
export const Compact: Story = {
  render: () => (
    <div className="flex w-[768px] gap-ds-4 bg-surface p-ds-6">
      <div className="w-48">
        <EmptyState compact title="No projects yet" />
      </div>
      <div className="w-64 self-start rounded-ds-lg bg-surface-raised">
        <EmptyState compact title="No subscriptions yet" inset="card" />
      </div>
      <div className="w-56 self-start rounded-ds-lg ds-glass p-ds-1">
        <EmptyState compact title="No matches" />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await document.fonts.ready;
    const lines = [...canvasElement.querySelectorAll<HTMLElement>("[data-compact]")];
    await expect(lines).toHaveLength(3);
    const looks = lines.map((line) => {
      const { fontSize, color } = getComputedStyle(line);
      return `${fontSize} ${color}`;
    });
    await expect(new Set(looks).size).toBe(1);
    await expect(looks[0]).toContain("12px");
    for (const line of lines) await expect(line.querySelector("svg, button")).toBeNull();
  },
};

/** Both variants side by side: a page, and a small space beside it. */
export const BothVariants: Story = {
  render: () => (
    <div className="flex h-[480px] w-[960px] bg-surface">
      <div className="w-56 bg-surface-sunken p-ds-2">
        <EmptyState compact title="No projects yet" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <EmptyState
          icon={icon}
          title="No GitHub repositories yet"
          description="Open a repository to see its pull requests."
          action={open}
          secondary={clone}
        />
      </div>
    </div>
  ),
};

const whole = (
  <EmptyState
    icon={icon}
    title="No GitHub repositories yet"
    description="Open a repository to see its pull requests."
    action={open}
  />
);

/**
 * Four content panels of one size: alone, without a sentence or a button, under a search field, and
 * under so much that it has to move. The first three have their icon at one height.
 */
export const OnAPage: Story = {
  render: () => (
    <div className="grid w-[960px] grid-cols-2 gap-ds-4 bg-canvas p-ds-4">
      {[
        [whole],
        [<EmptyState key="state" icon={<Search aria-hidden="true" />} title="No results" />],
        [<div key="field" className="h-10 rounded-ds-sm bg-fill-control" />, whole],
        [<div key="list" className="h-[180px] rounded-ds-sm bg-fill-control" />, whole],
      ].map((content, index) => (
        <div
          key={index}
          data-content-panel=""
          className="h-[420px] overflow-auto rounded-ds-lg bg-surface"
        >
          <div className="p-ds-4">
            {content.map((part, at) => (
              <Fragment key={at}>{part}</Fragment>
            ))}
          </div>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    await document.fonts.ready;
    const tops = [...canvasElement.querySelectorAll("[data-content-panel]")].map((panel) => {
      const tile = panel.querySelector("[data-empty-tile]")?.getBoundingClientRect();
      const box = panel.getBoundingClientRect();
      if (!tile) throw new Error("No empty state");
      return {
        top: Math.round(tile.top - box.top),
        off: Math.round(Math.abs(tile.left + tile.width / 2 - box.left - box.width / 2)),
      };
    });
    await expect(tops.map(({ off }) => off)).toEqual([0, 0, 0, 0]);
    await expect(new Set(tops.slice(0, 3).map(({ top }) => top)).size).toBe(1);
    // Past the block above it, by the gap and no more.
    await expect(tops[3]?.top).toBe(16 + 180 + 16);
  },
};
