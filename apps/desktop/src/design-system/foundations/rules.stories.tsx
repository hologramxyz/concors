import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CountMark } from "@/components/ui/count-mark";
import { GlassSurface } from "@/components/ui/glass-surface";
import { ListGroup, ListRow } from "@/components/ui/list-row";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SidebarItem } from "@/components/ui/sidebar-item";
import { StatusMark } from "@/components/ui/status-mark";
import { Page, Section } from "./page";

const meta: Meta = { title: "Foundations/Rules", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

/** Depth from tone, glass and spacing; shadow only as one soft ambient under floating layers. */
export const GlassAndElevation: Story = {
  render: () => (
    <Page
      title="Glass and elevation"
      lead="Canvas, surface, raised and sunken are tones, not borders. Glass is for floating and edge layers only, at most three at once, never inside a scrolling list, solid with reduced transparency."
    >
      <div className="relative flex gap-ds-3 rounded-ds-lg bg-canvas p-ds-4">
        <div className="flex-1 rounded-ds-lg bg-surface p-ds-4 text-[length:var(--text-ui)]">
          Surface (the work area)
          <div className="mt-ds-3 rounded-ds-lg bg-surface-raised p-ds-4">Raised (a card)</div>
          <div className="mt-ds-3 rounded-ds-md bg-surface-sunken p-ds-3">Sunken (a field)</div>
        </div>
        <GlassSurface className="absolute top-ds-8 right-ds-8 w-56 p-ds-3 text-[length:var(--text-ui)]">
          Glass: a menu floating over the page, with one ambient shadow (16px, 6%).
        </GlassSurface>
      </div>
    </Page>
  ),
};

const BANNED = [
  "Gradients and colour washes. The one exception: the 12px edge fade mask on scrolling chat (ScrollArea).",
  "Big or hard shadows and glows. Only one ambient shadow, 16px or less and 6% or less, under floating layers.",
  "Serif fonts or any font other than Geist and Geist Mono.",
  "Cards inside cards: no filled box, strip or panel inside a card or row.",
  "Tinted greys in dark mode: every dark grey has red = green = blue.",
  "Lines between groups. Only four lines stay: the split-pane seam, the files sidebar's edge, table cells, the composer's edge. Fields keep a 3:1 outline; cards, rows and panels have none.",
  "“·” as a separator, and added helper text or labels.",
];

export const BanList: Story = {
  render: () => (
    <Page title="The ban list" lead="What the design system never does, and the one exception.">
      <ul className="flex list-disc flex-col gap-ds-2 pl-ds-5 text-sm">
        {BANNED.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
    </Page>
  ),
};

/** Yellow is always a fill with ink on it. */
export const Yellow: Story = {
  render: () => (
    <Page
      title="How yellow is used"
      lead="Yellow is always a fill with ink text or ink icons on it, never text, icons or thin lines on light paper. It is never on a button, switch, focus ring or selection: those are ink (white in dark)."
    >
      <Section title="Not yellow">
        <div className="flex w-64 flex-col gap-ds-1 bg-canvas p-ds-2">
          <SidebarItem
            label="Supervisor"
            selected
            trailing={<CountMark count={3} tone="needs-you" />}
          />
          <SidebarItem label="Schedules" />
        </div>
        <ul className="list-disc pl-ds-5 text-[length:var(--text-ui)] text-fg-secondary">
          <li>
            Buttons, the composer's send button, the List/Board thumb, the selected sidebar row and
            the focus ring are ink (white in dark). See Primary action.
          </li>
          <li>Never yellow text, yellow icons or a thin yellow line on light paper: 1.01:1.</li>
          <li>The Supervisor character keeps its own colour and animation.</li>
        </ul>
      </Section>
    </Page>
  ),
};

function NeedsYouView({ primaryRows }: { primaryRows: boolean }) {
  const answer = primaryRows ? "default" : "secondary";
  return (
    <div className="flex w-80 flex-col gap-ds-3 bg-surface p-ds-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">Overview</span>
        <Button>New chat</Button>
      </div>
      <ListGroup
        label="Needs you"
        // Two copies of the same view sit side by side: name each group apart.
        aria-labelledby={undefined}
        aria-label={primaryRows ? "Needs you, don't" : "Needs you, do"}
      >
        <ListRow
          leading={<StatusMark status="needs-you" label="Needs you" />}
          title="Save system"
          actions={<Button variant={answer}>Allow</Button>}
        />
        <ListRow
          leading={<StatusMark status="needs-you" label="Needs you" />}
          title="Level select"
          actions={<Button variant={answer}>Blue</Button>}
        />
      </ListGroup>
    </div>
  );
}

/**
 * The primary action is monochrome: ink with white text in light, white with ink text in dark,
 * hover and pressed one shade off, neutral grey when disabled. At most one per screen, popup or
 * dialog; row and card actions, Needs-you answers included, are secondary.
 */
export const Primary: Story = {
  render: () => (
    <Page
      title="Primary action"
      lead="Ink with white text in light, white with ink text in dark; hover and pressed one shade off; neutral grey when disabled. The send button, the List/Board thumb, the selected sidebar row and the focus ring follow the same rule. Never yellow."
    >
      <Section title="Controls">
        <div className="flex flex-wrap items-center gap-ds-4">
          <Button>Primary action</Button>
          <Button disabled>Disabled</Button>
          <Button size="icon" aria-label="Send message" className="rounded-ds-pill!">
            <ArrowUp />
          </Button>
          <SegmentedControl
            aria-label="View"
            value="list"
            onValueChange={() => undefined}
            options={[
              { value: "list", label: "List" },
              { value: "board", label: "Board" },
            ]}
          />
        </div>
        <div className="flex w-64 flex-col gap-ds-1 bg-canvas p-ds-2">
          <SidebarItem label="Supervisor" selected />
          <SidebarItem label="Schedules" />
        </div>
      </Section>
      <Section title="One primary action per view">
        <p className="max-w-xl text-[length:var(--text-ui)] text-fg-secondary">
          At most one primary action per screen, popup or dialog. Actions on rows and cards are
          secondary, including the answers on Needs-you rows.
        </p>
        <div className="flex flex-wrap gap-ds-6">
          <Section title="Do">
            <NeedsYouView primaryRows={false} />
          </Section>
          <Section title="Don't">
            <NeedsYouView primaryRows />
          </Section>
        </div>
      </Section>
    </Page>
  ),
};
