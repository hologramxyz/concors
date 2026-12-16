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
const open = <Button size="lg">Open folder</Button>;
const clone = (
  <Button size="lg" variant="ghost">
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
    await expect(box(button).height).toBe(32);
    await expect(getComputedStyle(button).fontSize).toBe("14px");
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
