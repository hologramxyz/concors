import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ReactNode } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { Button } from "@/components/ui/button";
import { Collapse } from "@/components/ui/collapse";
import { Reveal } from "@/components/ui/reveal";
import {
  SidePanel,
  SidePanelClose,
  SidePanelPresence,
  SidePanelTitle,
} from "@/components/ui/side-panel";
import { primitive } from "../tokens";
import { Page, Section } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = {
  title: "Foundations/Motion",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const { duration, easing } = primitive.motion;

const LENGTHS = [
  ["fast", "Hover, press, colour"],
  ["quick", "Menus, tooltips, a change of icon"],
  [
    "base",
    "Anything that changes size or place: folds, cards arriving, things landing above the composer, Send and Stop",
  ],
  ["slow", "Dialogs, side panels, sidebars, a pane splitting or closing, page-level changes"],
] as const;

const CURVES = [
  ["move", "Size and place"],
  ["out", "Appearing"],
  ["in", "Leaving, and folds, cards and rows closing"],
] as const;

/** The words of docs/design-system/motion.md. */
const RULES = [
  "A size change moves as one: the space, the content and everything below move together. Nothing snaps first and glides after.",
  "Content fades in during the last two thirds of an opening. When something closes, the fade and the collapse run together over the whole exit duration.",
  "In a chat that sits at its foot, the content above an opening item glides; the scroll is made up for a little each frame, never all in one.",
  "A panel’s content keeps its final width while the panel opens or closes, so the text inside never wraps again on the way.",
  "Reversing halfway carries on from where it is, never from the end.",
  "A drag follows the pointer with no animation; letting go settles with base and move. A swiped phone panel carries on at the finger’s speed and settles on out, at slow.",
  "Reduced motion: size and place change at once; fades stay, at fast.",
  "Selection is always instant: the highlight, and the page or tab it opens, change at once.",
];

/** Each bar crosses on its token: the length it arrives in, and the shorter one it leaves in. */
function Tokens() {
  const [moved, setMoved] = useState(false);
  return (
    <Section title="Tokens">
      <div>
        <Button variant="outline" onClick={() => setMoved((value) => !value)}>
          {moved ? "Back" : "Play"}
        </Button>
      </div>
      {LENGTHS.map(([name, use]) => (
        <Track
          key={name}
          name={name}
          value={`${duration[name]} in, ${duration[`${name}-out`]} out`}
          use={use}
          moved={moved}
          transition={`left ${moved ? duration[name] : duration[`${name}-out`]} ${easing.move}`}
        />
      ))}
      {CURVES.map(([name, use]) => (
        <Track
          key={name}
          name={name}
          value={easing[name]}
          use={use}
          moved={moved}
          transition={`left ${duration.slow} ${easing[name]}`}
        />
      ))}
    </Section>
  );
}

function Track({
  name,
  value,
  use,
  moved,
  transition,
}: {
  name: string;
  value: string;
  use: string;
  moved: boolean;
  transition: string;
}) {
  return (
    <div className="flex items-center gap-ds-4 text-xs">
      <span className="w-72 shrink-0">
        <span className="mr-ds-2 font-mono">{name}</span>
        {value}
        <br />
        <span className="text-fg-secondary">{use}</span>
      </span>
      <span className="relative h-2 flex-1 rounded-ds-pill bg-fill-control">
        <span
          aria-hidden="true"
          className={`absolute top-0 size-2 rounded-ds-pill bg-fg-primary motion-reduce:transition-none ${moved ? "left-[calc(100%-8px)]" : "left-0"}`}
          style={{ transition }}
        />
      </span>
    </div>
  );
}

const card = "rounded-ds-lg bg-surface-raised p-ds-4 text-[length:var(--text-ui)]";

function Demo({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-ds-2">
      <h3 className="text-[length:var(--text-ui)] font-medium">{title}</h3>
      {children}
    </section>
  );
}

function Fold() {
  const [open, setOpen] = useState(false);
  return (
    <Demo title="A fold">
      <div className={card}>
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          Used 3 tools
        </Button>
        <Collapse open={open}>
          <ul className="flex flex-col gap-ds-1 pt-ds-3 text-fg-secondary">
            <li>Read the billing page</li>
            <li>Searched for plan names</li>
            <li>Ran the tests</li>
          </ul>
        </Collapse>
        <p className="pt-ds-3">What is below moves with it.</p>
      </div>
    </Demo>
  );
}

function Panel() {
  const [open, setOpen] = useState(false);
  return (
    <Demo title="A panel opening">
      <div className="relative flex h-56 overflow-hidden rounded-ds-lg bg-surface-raised text-[length:var(--text-ui)]">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-ds-3 p-ds-4">
          <Button variant="outline" onClick={() => setOpen((value) => !value)}>
            {open ? "Close the panel" : "Open the panel"}
          </Button>
          <p>The pane gives the panel its room, and takes it back.</p>
        </div>
        <SidePanelPresence>
          {open && (
            <SidePanel
              label="Details"
              className="w-72 shrink-0 bg-fill-control"
              header={(place) => (
                <>
                  <SidePanelTitle place={place}>Details</SidePanelTitle>
                  <SidePanelClose
                    place={place}
                    label="Close details"
                    onClick={() => setOpen(false)}
                  />
                </>
              )}
            >
              <p className="px-ds-4 text-fg-secondary">
                Its text is laid out at its final width, so no line wraps again while it opens.
              </p>
            </SidePanel>
          )}
        </SidePanelPresence>
      </div>
    </Demo>
  );
}

function Landing() {
  const [asking, setAsking] = useState(false);
  return (
    <Demo title="An item landing above the composer">
      <div className="flex h-72 flex-col overflow-hidden rounded-ds-lg bg-surface-raised p-ds-4 text-[length:var(--text-ui)]">
        <div className="flex min-h-0 flex-1 flex-col justify-end gap-ds-3 overflow-hidden pb-ds-4">
          <p className="self-end rounded-ds-lg bg-fill-control px-ds-4 py-ds-2">
            Run the tests before you open the pull request.
          </p>
          <p>They need a database. I will ask before I start one.</p>
        </div>
        <Reveal show={asking}>
          <div className="pb-ds-3">
            <div className="flex items-center justify-between rounded-ds-lg bg-fill-control p-ds-3">
              Start a test database?
              <Button onClick={() => setAsking(false)}>Allow once</Button>
            </div>
          </div>
        </Reveal>
        <div className="flex items-center justify-between rounded-(--ds-composer-radius) border border-border-default bg-(--ds-composer-bg) p-ds-3">
          <span className="text-fg-tertiary">Reply…</span>
          <Button variant="outline" onClick={() => setAsking((value) => !value)}>
            {asking ? "Take it away" : "Ask"}
          </Button>
        </div>
      </div>
    </Demo>
  );
}

/** The tokens, the rules, and the three moves most screens are made of. */
export const Motion: Story = {
  render: () => (
    <Page
      title="Motion"
      lead="Four lengths, each with a shorter one for leaving, and three curves. Every component reads its timing from these."
    >
      <Tokens />
      <Section title="Rules">
        <ol className="flex list-decimal flex-col gap-ds-2 pl-ds-5 text-[length:var(--text-ui)]">
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
      </Section>
      <Section title="In use">
        <Fold />
        <Panel />
        <Landing />
      </Section>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Each demo opens and shuts, and what has shut is gone.
    const fold = canvas.getByRole("button", { name: "Used 3 tools" });
    await userEvent.click(fold);
    await waitFor(() => expect(canvas.getByText("Ran the tests")).toBeVisible());
    await userEvent.click(fold);
    await waitFor(() => expect(canvas.getByText("Ran the tests")).not.toBeVisible());
    await userEvent.click(canvas.getByRole("button", { name: "Open the panel" }));
    const panel = await canvas.findByRole("complementary", { name: "Details" });
    await waitFor(() => expect(Math.round(panel.getBoundingClientRect().width)).toBe(234));
    await userEvent.click(canvas.getByRole("button", { name: "Close details" }));
    await waitFor(() => expect(canvas.queryByRole("complementary")).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Ask" }));
    await userEvent.click(await canvas.findByRole("button", { name: "Allow once" }));
    await waitFor(() => expect(canvas.queryByText("Start a test database?")).toBeNull());
    await scrollsToEnd(canvasElement);
  },
};
