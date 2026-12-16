import type { Meta, StoryObj } from "@storybook/react-vite";

import { EDGE_FADE } from "@/components/ui/edge-fade";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Page, Section } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = {
  title: "Foundations/Edge fade",
  parameters: { layout: "fullscreen" },
  play: ({ canvasElement }) => scrollsToEnd(canvasElement),
};
export default meta;

const CURVE = [
  ["At the edge", "0%", "transparent"],
  ["1/8 in", "1%", "--ds-opacity-edge-1"],
  ["2/8", "4%", "--ds-opacity-edge-2"],
  ["3/8", "13%", "--ds-opacity-edge-3"],
  ["Halfway", "29%", "--ds-opacity-edge-4"],
  ["5/8", "49%", "--ds-opacity-edge-5"],
  ["6/8", "72%", "--ds-opacity-edge-6"],
  ["7/8", "91%", "--ds-opacity-edge-7"],
  ["Where the zone starts", "100%", "all of it"],
] as const;
const BLUR = [
  ["1px", "where the zone starts", "--ds-blur-edge-1"],
  ["2px", "from a fifth in", "--ds-blur-edge-2"],
  ["4px", "from two fifths in", "--ds-blur-edge-3"],
  ["8px", "from three fifths, to the edge", "--ds-blur-edge-4"],
] as const;
const WHERE = {
  small: "Lists, menus, popovers, tabs, and both sidebars above their cards.",
  large: "Conversations: under the Agent header and the page band, and above the composer.",
} as const;

/** The one way a scroll area fades at an edge: two lengths, one curve, four blur steps. */
export const EdgeFade: StoryObj = {
  render: () => (
    <Page
      title="Edge fade"
      lead="Where a list or a conversation scrolls past an edge, its content fades to nothing there and blurs on the way. One component, two lengths, one curve."
    >
      <Section title="Live: scroll them">
        <div className="flex gap-ds-6">
          {(["small", "large"] as const).map((size) => (
            <div key={size} className="flex flex-1 flex-col gap-ds-2">
              <ScrollArea
                size={size}
                tabIndex={0}
                aria-label={`${size} example`}
                className="h-56 rounded-ds-lg bg-surface-raised px-ds-4 text-sm"
                ref={(node) => {
                  // The filled row halfway into the fade at the foot: its fill dissolves too.
                  const row = node?.querySelector<HTMLElement>("[data-filled]");
                  if (!node || !row) return;
                  const middle = row.getBoundingClientRect().top + row.offsetHeight / 2;
                  const start = node.getBoundingClientRect().bottom - EDGE_FADE[size];
                  node.scrollTop += middle - start;
                }}
              >
                {Array.from({ length: 20 }, (_, index) => (
                  <p
                    key={index}
                    {...(index === 10 ? { "data-filled": "" } : {})}
                    className={
                      index === 10
                        ? "-mx-ds-2 rounded-ds-sm ds-row-selected px-ds-2 py-ds-2"
                        : "py-ds-1"
                    }
                  >
                    {index + 1}. The release notes are ready for review.
                  </p>
                ))}
              </ScrollArea>
              <p className="text-xs text-fg-secondary">
                --ds-size-edge-fade-{size}, {EDGE_FADE[size]}px. {WHERE[size]}
              </p>
            </div>
          ))}
        </div>
      </Section>
      <Section title="The curve: how much of the content shows">
        <div className="flex gap-ds-2">
          {CURVE.map(([where, amount, name]) => (
            <div key={where} className="flex flex-1 flex-col gap-ds-1 text-xs text-fg-secondary">
              <div className="h-ds-12 overflow-hidden rounded-ds-sm bg-surface-raised">
                <div className="h-full bg-fg-primary" style={{ opacity: amount }} />
              </div>
              <span className="text-fg-primary">{amount}</span>
              <span>{where}</span>
              <span className="font-mono">{name}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="The blur: four layers, each feathered in and out over its own slice">
        <div className="flex gap-ds-2">
          {BLUR.map(([amount, reach, name]) => (
            <div key={amount} className="flex flex-1 flex-col gap-ds-1 text-xs text-fg-secondary">
              <span className="text-sm text-fg-primary" style={{ filter: `blur(var(${name}))` }}>
                Ready for review
              </span>
              <span className="text-fg-primary">{amount}</span>
              <span>{reach}</span>
              <span className="font-mono">{name}</span>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Rules">
        <ul className="flex list-disc flex-col gap-ds-1 pl-ds-5 text-sm">
          <li>It shows only while there is content past that edge.</li>
          <li>It shortens near the end of a list, so the last item is always clear.</li>
          <li>Under something that floats (a sidebar&apos;s cards) the content is already gone.</li>
          <li>
            With reduced transparency or reduced motion the same fade stays, without the blur.
          </li>
          <li>Nothing else fades or blurs an edge: no local mask, gradient or wash.</li>
        </ul>
      </Section>
    </Page>
  ),
};
