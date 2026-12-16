import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, type ReactNode } from "react";
import { expect, waitFor } from "storybook/test";

import { TabStrip } from "@/workspace/tab-strip";
import { Command, CommandInput, CommandItem, CommandList } from "./command";
import { EDGE_FADE } from "./edge-fade";
import { ScrollArea } from "./scroll-area";
import { SidebarCard, SidebarCardPlace, SidebarList } from "./sidebar-card";

const meta: Meta = { title: "UI/Edge fade", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const LINES = [
  "The launch needs a decision on the release date.",
  "Product-fit questions are being screened now.",
  "pnpm --filter @concors/desktop test:stories",
  "Billing copy is ready for review in Pull requests.",
  "The empty states audit is on the board too.",
];
const rows = (count: number) =>
  Array.from({ length: count }, (_, index) => (
    <p key={index} data-row="" className="py-ds-1">
      {LINES[index % LINES.length]}
    </p>
  ));

function Area({ size, at }: { size: "small" | "large"; at: number }) {
  return (
    <figure className="flex flex-col gap-ds-2">
      <ScrollArea
        size={size}
        tabIndex={0}
        aria-label={`Messages, ${size}`}
        className="h-64 w-96 rounded-ds-lg bg-surface px-ds-4 text-sm"
        ref={(node) => {
          if (node) node.scrollTop = at;
        }}
      >
        {rows(24)}
      </ScrollArea>
      <figcaption className="text-xs text-fg-secondary">
        {size} {EDGE_FADE[size]}
      </figcaption>
    </figure>
  );
}

const root = () => getComputedStyle(document.documentElement);
const token = (name: string) => root().getPropertyValue(name).trim();

/** One instance against the tokens: the mask's curve, the four blur steps, and its two lengths. */
async function check(fade: HTMLElement) {
  const style = getComputedStyle(fade);
  const curve = ["1", "2", "3", "4", "5", "6", "7"].map(
    (stop) => parseFloat(token(`--ds-opacity-edge-${stop}`)) / 100,
  );
  const stops = [...style.maskImage.matchAll(/rgba\(0, 0, 0, ([\d.]+)\)/g)].map((stop) =>
    Number(stop[1]),
  );
  // Nothing, then each eighth of the way in; then the same back at the other edge.
  await expect(stops).toEqual([0, ...curve, ...curve.toReversed(), 0]);
  const size = fade.dataset.edgeFade as keyof typeof EDGE_FADE;
  const longest = parseFloat(token(`--ds-size-edge-fade-${size}`));
  await expect(longest).toBe(EDGE_FADE[size]);
  for (const edge of ["start", "end"] as const) {
    const length = parseFloat(style.getPropertyValue(`--edge-${edge}`));
    // Longer where a sidebar's goes on under its cards.
    const longer = edge === "end" ? parseFloat(style.getPropertyValue("--edge-zone-end")) : 0;
    await expect(length).toBeLessThanOrEqual(longer || longest);
    const blur = fade.querySelector<HTMLElement>(`:scope > [data-edge-blur="${edge}"]`);
    if (!blur) continue;
    await expect(getComputedStyle(blur).display).toBe(length ? "block" : "none");
    const along = fade.dataset.axis === "x" ? blur.offsetWidth : blur.offsetHeight;
    await expect(along).toBe(length);
    await expect([...blur.children].map((layer) => getComputedStyle(layer).backdropFilter)).toEqual(
      [1, 2, 3, 4].map((step) => `blur(${token(`--ds-blur-edge-${step}`)})`),
    );
    // Each feathered over its own slice, a fifth further in than the last: none is on at the start.
    await expect(
      [...blur.children].map((layer) =>
        [...getComputedStyle(layer).maskImage.matchAll(/(-?[\d.]+)%/g)].map((stop) =>
          Math.round(Number(stop[1])),
        ),
      ),
    ).toEqual([
      [40, 60, 80, 100],
      [20, 40, 60, 80],
      [0, 20, 40, 60],
      [-20, 0, 20, 40],
    ]);
  }
}

const lengths = (fade: HTMLElement | null) =>
  fade &&
  ["start", "end"].map((edge) =>
    parseFloat(getComputedStyle(fade).getPropertyValue(`--edge-${edge}`)),
  );

/** Part-way down: both lengths, at both edges. */
export const SmallAndLarge: Story = {
  render: () => (
    <div className="flex gap-ds-6 bg-canvas p-ds-6">
      <Area size="small" at={122} />
      <Area size="large" at={122} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const fades = [...canvasElement.querySelectorAll<HTMLElement>("[data-edge-fade]")];
    await waitFor(() =>
      expect(fades.map(lengths)).toEqual([
        [32, 32],
        [48, 48],
      ]),
    );
    for (const fade of fades) await check(fade);
  },
};

/** At each end of the list that edge has nothing past it, so its first and last line are clear. */
export const AtTheEnds: Story = {
  render: () => (
    <div className="flex gap-ds-6 bg-canvas p-ds-6">
      <Area size="large" at={0} />
      <Area size="large" at={9999} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const fades = [...canvasElement.querySelectorAll<HTMLElement>("[data-edge-fade]")];
    await waitFor(() =>
      expect(fades.map(lengths)).toEqual([
        [0, 48],
        [48, 0],
      ]),
    );
    // Coming up to the end, it shortens with what is left.
    const list = canvasElement.querySelectorAll<HTMLElement>('[aria-label^="Messages"]')[1];
    list?.scrollBy({ top: -20 });
    await waitFor(() => expect(lengths(fades[1] ?? null)).toEqual([48, 20]));
    list?.scrollBy({ top: 20 });
  },
};

/** With reduced transparency or reduced motion: the same fade, with no blur over it. */
export const Fallback: Story = {
  render: () => (
    <div className="flex gap-ds-6 bg-canvas p-ds-6 [&_[data-edge-blur]]:hidden">
      <Area size="small" at={122} />
      <Area size="large" at={122} />
    </div>
  ),
};

function Tabs() {
  const list = useRef<HTMLDivElement>(null);
  return (
    <TabStrip
      listRef={list}
      scopeId="story"
      activeId="tab-4"
      order="story"
      dragSlot={null}
      dragRegion={false}
    >
      {Array.from({ length: 12 }, (_, index) => (
        <button
          key={index}
          type="button"
          {...(index === 4 ? { "data-active-tab": "" } : {})}
          className="flex h-[28px] shrink-0 items-center rounded-ds-sm bg-fill-control px-ds-3 text-sm"
        >
          Chat {index + 1}
        </button>
      ))}
    </TabStrip>
  );
}

/** Where the app uses it, as its own components draw it. */
function Places() {
  const place = (name: string, children: ReactNode) => (
    <section className="flex flex-col gap-ds-2">
      <h2 className="text-xs text-fg-secondary">{name}</h2>
      {children}
    </section>
  );
  return (
    <div className="flex flex-wrap gap-ds-6 bg-canvas p-ds-6 text-fg-primary">
      {place("Conversation", <Area size="large" at={122} />)}
      {place(
        "Sidebar, under its cards",
        <div className="flex h-64 w-[216px] flex-col bg-sidebar text-ui">
          <SidebarList
            cards={
              <SidebarCardPlace show>
                <SidebarCard title="Sign in to Concors" onDismiss={() => undefined} />
              </SidebarCardPlace>
            }
          >
            {Array.from({ length: 12 }, (_, index) => (
              <button
                key={index}
                type="button"
                className="flex h-9 w-full items-center rounded-ds-sm px-ds-2 text-fg-primary"
              >
                Project {index + 1}
              </button>
            ))}
          </SidebarList>
        </div>,
      )}
      {place(
        "Menus and the palette",
        <Command className="h-64 w-72 rounded-ds-lg bg-surface-raised">
          <CommandInput placeholder="Search" aria-label="Search" />
          <CommandList className="max-h-48">
            {Array.from({ length: 16 }, (_, index) => (
              <CommandItem key={index}>Command {index + 1}</CommandItem>
            ))}
          </CommandList>
        </Command>,
      )}
      {place(
        "Tabs",
        <div className="w-80">
          <Tabs />
        </div>,
      )}
    </div>
  );
}

/**
 * Every instance uses the component's tokens, and no rule in the app's CSS fades or blurs an edge
 * any other way: a mask belongs to this component (or to the split line's own ends), and a backdrop
 * blur to it or to glass.
 */
export const EveryInstance: Story = {
  render: () => <Places />,
  play: async ({ canvasElement }) => {
    const fades = () => [...canvasElement.querySelectorAll<HTMLElement>("[data-edge-fade]")];
    await waitFor(() => expect(fades().every((fade) => fade.dataset.fadeEnd)).toBe(true));
    await expect(fades()).toHaveLength(4);
    for (const fade of fades()) await check(fade);
    const walk = (list: CSSRuleList): CSSStyleRule[] =>
      [...list].flatMap((rule) => [
        ...(rule instanceof CSSStyleRule ? [rule] : []),
        ...("cssRules" in rule ? walk(rule.cssRules as CSSRuleList) : []),
      ]);
    const strays = [...document.styleSheets]
      .flatMap((sheet) => walk(sheet.cssRules))
      .filter(({ selectorText, style }) => {
        const own = /\.ds-edge-fade|\.pane-resize-handle/.test(selectorText);
        const mask = style.getPropertyValue("mask-image");
        const blur = style.getPropertyValue("backdrop-filter");
        const named = /^$|^none$|--ds-glass-blur|--tw-|--edge-blur-layer/.test(blur);
        return (
          (!own && mask && mask !== "none") || (!named && !/mobile|backdrop/.test(selectorText))
        );
      })
      .map((rule) => rule.selectorText);
    await expect(strays).toEqual([]);
  },
};
