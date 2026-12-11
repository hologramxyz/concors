import type { Meta, StoryObj } from "@storybook/react-vite";

import { primitive } from "../tokens";
import { Page, Section } from "./page";

const meta: Meta = {
  title: "Foundations/Type, spacing and radii",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const USES: Record<string, string> = {
  12: "Small: meta, counts, labels",
  13: "UI: sidebars, tabs, buttons, body of the interface",
  14: "Reading: chat text, fields, dialog bodies",
  15: "Titles: page and dialog titles only",
};

export const Type: Story = {
  render: () => (
    <Page
      title="Type"
      lead="Geist and Geist Mono only. Four sizes; weights 400, 500 and 600. Never a serif or another display face."
    >
      {Object.entries(primitive.font.size).map(([step, size]) => (
        <div key={step} className="flex items-baseline gap-ds-4">
          <span className="w-28 shrink-0 font-mono text-xs text-fg-secondary">
            {size} / {(primitive.font.leading as Record<string, string>)[step]}
          </span>
          <span style={{ fontSize: size }}>{USES[step]}</span>
        </div>
      ))}
      <Section title="Weights">
        {Object.entries(primitive.font.weight).map(([name, weight]) => (
          <p key={name} className="text-sm" style={{ fontWeight: weight }}>
            {name} {weight}: The quick review is ready.
          </p>
        ))}
      </Section>
      <Section title="Mono">
        <p className="font-mono text-[length:var(--text-ui)]">
          pnpm --filter @concors/desktop tokens
        </p>
      </Section>
    </Page>
  ),
};

export const Spacing: Story = {
  render: () => (
    <Page
      title="Spacing"
      lead="A 4px scale. Group with space instead of lines: 8px inside a group, 20 to 24px between groups."
    >
      {Object.entries(primitive.space).map(([step, size]) => (
        <div key={step} className="flex items-center gap-ds-4 text-xs">
          <span className="w-24 font-mono text-fg-secondary">
            ds-{step} {size}
          </span>
          <span
            aria-hidden="true"
            className="h-3 rounded-ds-sm bg-fill-active"
            style={{ width: size }}
          />
        </div>
      ))}
    </Page>
  ),
};

export const Radii: Story = {
  render: () => (
    <Page
      title="Radii"
      lead="6px for small parts, 10px for controls and fields, 14px for cards and floating layers, a pill for buttons, sidebar rows and counts."
    >
      <div className="flex gap-ds-6">
        {Object.entries(primitive.radius).map(([name, radius]) => (
          <div key={name} className="flex flex-col items-center gap-ds-2 text-xs">
            <span
              aria-hidden="true"
              className="h-14 w-24 bg-surface-raised"
              style={{
                borderRadius: radius,
                boxShadow: "inset 0 0 0 1px var(--ds-border-control)",
              }}
            />
            <span className="font-mono text-fg-secondary">
              {name} {radius}
            </span>
          </div>
        ))}
      </div>
    </Page>
  ),
};
