import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowUp, Hand } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CountMark } from "@/components/ui/count-mark";
import { GlassSurface } from "@/components/ui/glass-surface";
import { Input } from "@/components/ui/input";
import { ListGroup, ListRow } from "@/components/ui/list-row";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { SidebarItem } from "@/components/ui/sidebar-item";
import { StatusMark } from "@/components/ui/status-mark";
import { Page, Section } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = {
  title: "Foundations/Rules",
  parameters: { layout: "fullscreen" },
  play: ({ canvasElement }) => scrollsToEnd(canvasElement),
};
export default meta;
type Story = StoryObj;

/** Depth from tone, glass and spacing; shadow only as the soft floating elevation. */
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
          <div className="mt-ds-3 rounded-ds-sm bg-surface-sunken p-ds-3">Sunken</div>
        </div>
        <GlassSurface className="absolute top-ds-8 right-ds-8 w-56 p-ds-3 text-[length:var(--text-ui)]">
          Glass: a menu floating over the page, on the floating elevation.
        </GlassSurface>
      </div>
      <Section title="Elevation: --ds-shadow-floating">
        <p className="max-w-xl text-xs text-fg-secondary">
          One token for every floating layer (menus, popovers, toasts, the composer, dialogs): a
          tight layer and a wide one, both very faint. Light: 0 1px 2px at 4% and 0 12px 32px at 6%.
          Dark: nearly none; depth comes from the surface tone. Cards and rows have no shadow.
        </p>
        <div className="flex flex-wrap gap-ds-8 bg-surface p-ds-8">
          {[
            ["Before: one layer, 0 6px 16px at 6%", "0 6px 16px rgb(0 0 0 / 0.06)"],
            ["Now: the floating elevation", "var(--ds-shadow-floating)"],
          ].map(([label, shadow]) => (
            <div
              key={label}
              className="flex h-28 w-56 items-end rounded-ds-lg bg-surface-raised p-ds-3 text-xs text-fg-secondary"
              style={{ boxShadow: shadow }}
            >
              {label}
            </div>
          ))}
        </div>
      </Section>
    </Page>
  ),
};

const BANNED = [
  "Gradients and colour washes. The one exception: the Edge fade, where a scroll area's content ends (Foundations → Edge fade).",
  "Big or hard shadows and glows. Only the floating elevation (two faint layers, 6% or less) under floating layers; none on cards or rows.",
  "Serif fonts or any font other than Geist and Geist Mono.",
  "Cards inside cards: no filled box, strip or panel inside a card or row.",
  "Tinted greys in dark mode: every dark grey has red = green = blue.",
  "Lines between groups, outside menus. In menus and popovers a 1px divider at the faint border token sets groups apart, inset by the menu's padding, 4px above and below, above a group's label and never inside a labelled group. Everywhere else spacing groups, and only four lines stay: the split-pane seam, the files sidebar's edge, table cells, the composer's edge. Fields (search and filter fields too) are marked by their fill, a step above the surface, inside a faint 1px edge at radius 8, never a pill; the 3:1 edge is the focus edge. Cards, rows and panels have no edge.",
  "Full-width buttons on desktop. A button is as wide as its label and lines up with the text above it, in pages, Settings and dialogs alike; only a phone's may fill the width. Fields that open a menu, and rows, are not buttons in this sense.",
  "“·” as a separator, and added helper text or labels.",
  "The 4px radius (xs) on anything but a check: it is the checkbox's box only (a radio is a circle).",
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

/**
 * Attention uses one colour, the Supervisor bot's, yellow by default, and nothing else does: the
 * Needs-you count and label, needs-you marks, next steps and attention notices.
 */
export const Attention: Story = {
  render: () => (
    <Page
      title="Attention"
      lead="Attention uses one colour: the Supervisor bot's colour, yellow by default. Pill text is ink or white by perceived contrast, and it is always a fill with text or an icon on it. Small marks (dots, squares) on light surfaces are darker, to reach 3:1; on dark they are the colour itself. Lilac is only for text selection."
    >
      <Section title="Do">
        <div className="flex flex-wrap items-center gap-ds-4">
          <CountMark count={3} tone="needs-you" label="need you" />
          <span className="inline-flex h-[18px] items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention">
            2 need you
          </span>
          <StatusMark status="needs-you" label="Needs you" />
          <StatusMark status="needs-you" shape="square" label="Needs you" />
          <div className="flex items-center gap-ds-2 rounded-ds-md bg-attention px-ds-3 py-ds-2 text-[length:var(--text-ui)] text-on-attention">
            <Hand aria-hidden="true" className="size-3.5" />
            Save system is waiting for your answer
          </div>
        </div>
        <div className="flex w-64 flex-col gap-ds-1 bg-canvas p-ds-2">
          <SidebarItem
            label="Tasks"
            selected
            trailing={<CountMark count={3} tone="needs-you" label="need you" />}
          />
          <SidebarItem
            label="Schedules"
            trailing={<CountMark count={1} tone="needs-you" label="needs you" />}
          />
        </div>
        <ul className="list-disc pl-ds-5 text-[length:var(--text-ui)] text-fg-secondary">
          <li>The Needs-you count and the Needs-you label.</li>
          <li>Needs-you marks, and notices that ask for the user's answer.</li>
          <li>The next step on a Needs you card.</li>
          <li>What a bot waits for, such as Waiting for approval.</li>
        </ul>
      </Section>
      <Section title="Don't">
        <div className="flex flex-wrap items-center gap-ds-4">
          <Button className="bg-attention text-on-attention hover:bg-attention">Continue</Button>
          <Input
            aria-label="Name, don't"
            defaultValue="A yellow focus ring"
            className="w-48 border-attention ring-2 ring-attention"
          />
        </div>
        <ul className="list-disc pl-ds-5 text-[length:var(--text-ui)] text-fg-secondary">
          <li>
            Never on any other button, a switch, link, focus ring or selection: those are ink (white
            in dark). See Primary action.
          </li>
          <li>Never yellow text, yellow icons or a thin yellow line on light paper: 1.4:1.</li>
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
      lead="Ink with white text in light, white with ink text in dark; hover and pressed one shade off; neutral grey when disabled. The send button, the List/Board thumb and the focus ring follow the same rule. Never yellow. Every button is a pill (999px) at every size and in every variant, unless someone picks Square in Settings → Appearance → Corner style: then buttons are square with everything else."
    >
      <Section title="Controls">
        <div className="flex flex-wrap items-center gap-ds-4">
          <Button>Primary action</Button>
          <Button disabled>Disabled</Button>
          <Button size="icon" aria-label="Send message">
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
      </Section>
      <Section title="Selected row">
        <p className="max-w-xl text-[length:var(--text-ui)] text-fg-secondary">
          One selection for every selected row, in the app sidebar and the Settings sidebar: an ink
          fill with white text in light, at the row radius (8, never a pill); in dark an overlay,
          white at 10%, a step above the 4% hover fill (at least 1.2:1) and above whatever the
          sidebar shows, see-through on the Mac or solid (at least 1.25:1), as the selected tab is,
          with text and icon at full white against the grey text of other rows; quieter text on it
          is 70% white. Hover never changes the selected row, and a hovered row stays fainter than
          the selected one.
        </p>
        <div className="flex w-64 flex-col gap-ds-1 bg-canvas p-ds-2">
          <SidebarItem label="Tasks" selected />
          <SidebarItem label="Artifacts" />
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
