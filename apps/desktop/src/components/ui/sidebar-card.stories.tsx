import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, waitFor } from "storybook/test";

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
  { title: "Close to the chat limit", action: small("Review") },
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

function Example({ shown }: { shown: typeof cards }) {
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
            className="flex h-9 w-full items-center rounded-ds-sm px-ds-2 text-left text-fg-primary"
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
 * Rows start to fade 32 above the cards and go on under the glass, blurred, until they are gone 96 in;
 * at the end the last row is 8 above them. Every card is the same glass, with one hairline all round:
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
    await waitFor(() => {
      const top = box(seen()[0]).top;
      return expect([box(blur).top, box(blur).bottom]).toEqual([top - 32, top + 96]);
    });
    await expect(fade()).toBe(128);
    // Rows go on under the first card: nothing solid cuts the list off there.
    const under = [...list.querySelectorAll("[data-row]")].some(
      (row) => box(row).bottom > box(seen()[0]).top + 8 && box(row).top < box(seen()[0]).bottom,
    );
    await expect(under).toBe(true);
    for (const [index, card] of seen().entries()) {
      const style = getComputedStyle(card);
      await expect([style.borderTopLeftRadius, style.padding, style.borderTopWidth]).toEqual([
        "16px",
        "12px",
        "0px",
      ]);
      const [dismiss, action] = [
        card.querySelector("[aria-label]"),
        card.querySelector(".flex button"),
      ];
      await expect([
        box(dismiss).top - box(card).top,
        box(card).right - box(dismiss).right,
      ]).toEqual([10, 10]);
      await expect(box(action).height).toBe(24);
      await expect(style.backdropFilter).toContain("blur(32px)");
      // The hairline, inside the card and the same on every side, then the two layers of shadow.
      await expect(style.boxShadow).toMatch(/0px 0px 0px 1px inset.*0px 12px 32px 0px$/);
      const next = seen()[index + 1];
      if (next) await expect(box(next).top - box(card).bottom).toBe(8);
    }
    list.scrollTop = list.scrollHeight;
    const last = [...list.querySelectorAll("[data-row]")].at(-1);
    await expect(Math.round(box(seen()[0]).top - box(last).bottom)).toBe(8);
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
