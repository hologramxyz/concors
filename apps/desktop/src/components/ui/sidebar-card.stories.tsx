import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, waitFor } from "storybook/test";

import { cn } from "cn";
import { Button } from "./button";
import { SidebarCard, SidebarCardPlace, SidebarList } from "./sidebar-card";

const meta: Meta = { title: "UI/Sidebar card", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const small = (label: string) => (
  <Button variant="outline" size="sm">
    {label}
  </Button>
);
const cards = [
  {
    title: "110 of 128 chats saved",
    description: "At the limit, new chats can replace the oldest closed chats.",
    action: small("Review chats"),
  },
  { title: "Notifications are off for Concors", action: small("Open System Settings") },
  {
    title: "Sign in to Concors",
    description: "Use cloud machines and Concors on your phone.",
    action: small("Sign in"),
  },
  {
    title: "Concors for iOS",
    description: "Keep up with your agents from your phone.",
    action: small("Get the iOS app"),
  },
];

function Example({ shown, selected }: { shown: typeof cards; selected?: number }) {
  const [gone, setGone] = useState<string[]>([]);
  return (
    <nav className="flex h-[640px] w-[216px] flex-col bg-canvas text-ui">
      <SidebarList
        className="space-y-0.5 pt-3"
        cards={shown.map((card) => (
          <SidebarCardPlace key={card.title} show={!gone.includes(card.title)}>
            <SidebarCard {...card} onDismiss={() => setGone((titles) => [...titles, card.title])} />
          </SidebarCardPlace>
        ))}
      >
        {Array.from({ length: 24 }, (_, index) => (
          <button
            key={index}
            type="button"
            data-row=""
            className={cn(
              "flex h-9 w-full items-center rounded-ds-sm px-ds-2 text-left text-fg-primary",
              index === selected && "ds-row-selected",
            )}
          >
            Project {index + 1}
          </button>
        ))}
      </SidebarList>
      <div className="h-[52px] shrink-0" />
    </nav>
  );
}

const box = (element: Element | null | undefined) => {
  if (!element) throw new Error("Not there");
  return element.getBoundingClientRect();
};

/**
 * Rows go on under every card to the foot of the last, blurred through the glass;
 * at the end the last row is 8 above them. Every card is the same glass, with its lit rim all round:
 * radius 16, 12 inside, 8 apart, the × in one place. Dismissing them all leaves the plain list.
 */
export const OverAList: Story = {
  render: () => <Example shown={cards} />,
  play: async ({ canvasElement, userEvent }) => {
    const list = canvasElement.querySelector<HTMLElement>("[data-sidebar-list]");
    if (!list) throw new Error("No list");
    const seen = () => [
      ...canvasElement.querySelectorAll<HTMLElement>('[data-slot="sidebar-card"]'),
    ];
    await expect(list.offsetWidth).toBe(list.clientWidth);
    const fade = () =>
      parseFloat(
        getComputedStyle(list.closest(".ds-edge-fade") ?? list).getPropertyValue("--edge-end"),
      );
    const blur = canvasElement.querySelector('[data-edge-blur="end"]');
    // From 32 above the first card to 96 under its top.
    const dim = () => {
      const { maskImage } = getComputedStyle(list);
      return [...maskImage.matchAll(/calc\(100% - ([\d.]+)px\)/g)].map((stop) => Number(stop[1]));
    };
    // A font swap can rewrap the descriptions and resize the floating stack.
    await document.fonts.ready;
    const [firstTop, foot] = [box(seen()[0]).top, box(seen().at(-1)).bottom];
    // All there until 32 above the first card, then dimmed under them all, never gone before the foot.
    await waitFor(() => expect(dim()).toEqual([foot - firstTop + 32, foot - firstTop]));
    await expect(box(list).bottom).toBe(foot);
    await waitFor(() => expect(fade()).toBe(32));
    await expect(box(blur).bottom).toBe(foot);
    // Rows go on under the first card: nothing solid cuts the list off there.
    const under = [...list.querySelectorAll("[data-row]")].some(
      (row) => box(row).bottom > box(seen()[0]).top + 8 && box(row).top < box(seen()[0]).bottom,
    );
    await expect(under).toBe(true);
    for (const [index, card] of seen().entries()) {
      const style = getComputedStyle(card);
      // The rim's hairline: half a pixel, which a 1x screen draws as one.
      const rim = parseFloat(style.borderTopWidth);
      await expect([0.5, 1]).toContain(rim);
      await expect([style.borderTopLeftRadius, style.padding]).toEqual(["16px", "12px"]);
      const [dismiss, action] = [
        card.querySelector("[aria-label]"),
        card.querySelector(":scope > div.flex > button"),
      ];
      await expect([
        box(dismiss).top - box(card).top - rim,
        box(card).right - box(dismiss).right - rim,
      ]).toEqual([10, 10]);
      const copy = card.querySelectorAll("p");
      if (copy.length > 1) await expect(box(copy[1]).top - box(copy[0]).bottom).toBe(4);
      await expect(box(action).top - box(copy[copy.length - 1]).bottom).toBe(8);
      await expect(box(action).height).toBe(24);
      await expect(style.backdropFilter).toContain("blur(8px)");
      // The rim on its border, the shade inside its foot, then the two layers of shadow.
      await expect(style.backgroundClip).toBe("border-area, border-box");
      await expect(style.boxShadow).toMatch(/0px -10px 12px -10px inset.*0px 12px 32px 0px$/);
      const next = seen()[index + 1];
      if (next) await expect(box(next).top - box(card).bottom).toBe(8);
    }
    const last = [...list.querySelectorAll("[data-row]")].at(-1);
    await waitFor(() => {
      list.scrollTop = list.scrollHeight;
      expect(Math.round(box(seen()[0]).top - box(last).bottom)).toBe(8);
    });
    await waitFor(() => expect(fade()).toBe(0));
    for (const card of cards) {
      const dismiss = seen()
        .find((item) => item.textContent.includes(card.title))
        ?.querySelector("[aria-label]");
      if (dismiss) await userEvent.click(dismiss);
    }
    // Each closes its room before it goes.
    await waitFor(() => expect(seen()).toHaveLength(0));
    list.scrollTop = 0;
  },
};

/** At rest, with the cards most people meet. */
export const TwoCards: Story = { render: () => <Example shown={cards.slice(2)} /> };

/**
 * The selected row under the glass, the hardest thing to read over: ink in light. It dims as it goes
 * under, and the cards' text stays at 4.5:1 (e2e/guest-sign-in-card.spec.ts measures it). axe reads the
 * dimmed row itself, which the cards cover, so its contrast rule is off.
 */
export const OverTheSelectedRow: Story = {
  parameters: { a11y: { config: { rules: [{ id: "color-contrast", enabled: false }] } } },
  render: () => <Example shown={cards.slice(2)} selected={13} />,
};
