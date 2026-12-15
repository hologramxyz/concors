import type { Meta, StoryObj } from "@storybook/react-vite";

import { primitive } from "../tokens";
import { Page, Section } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = {
  title: "Foundations/Type, spacing and radii",
  parameters: { layout: "fullscreen" },
  play: ({ canvasElement }) => scrollsToEnd(canvasElement),
};
export default meta;
type Story = StoryObj;

const USES: Record<string, string> = {
  12: "Meta, counts, timestamps, captions",
  14: "UI text, buttons, inputs, the sidebar and chat",
  16: "Page and dialog titles (ds-page-title: 16, medium)",
  20: "Page and empty-state headings",
  24: "Large page headings",
};

/** Tailwind's size names and the step each one resolves to, so screens follow without edits. */
const TAILWIND: [string, string][] = [
  ["text-xs", "12"],
  ["text-ui, text-sm, text-base", "14"],
  ["text-lg", "16"],
  ["text-xl", "20"],
  ["text-2xl, text-3xl", "24"],
];

export const Type: Story = {
  render: () => (
    <Page
      title="Type"
      lead="Geist and Geist Mono only. Five even sizes, 12, 14, 16, 20 and 24, with line heights on the 4px grid; weights 400, 500 and 600. Never a serif or another display face."
    >
      {Object.entries(primitive.font.size).map(([step, size]) => (
        <div key={step} className="flex items-baseline gap-ds-4">
          <span className="w-28 shrink-0 font-mono text-xs text-fg-secondary">
            {size} / {(primitive.font.leading as Record<string, string>)[step]}
          </span>
          <span
            style={{
              fontSize: size,
              lineHeight: (primitive.font.leading as Record<string, string>)[step],
            }}
          >
            {USES[step]}
          </span>
        </div>
      ))}
      <Section title="Tailwind names">
        {TAILWIND.map(([names, step]) => (
          <p key={names} className="text-xs text-fg-secondary">
            <span className="font-mono text-fg-primary">{names}</span> → {step}px
          </p>
        ))}
      </Section>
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
      lead="A 4px scale. Group with space instead of lines: 8px between related items, 16 between groups, 32 between sections (see Layout)."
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
      lead="8px for every row, selected or hovered (sidebar and Settings rows, workspace and chat rows, list rows, menu and command items), every field (input, textarea, input group, search and filter fields) and small parts (kbd, small marks, tooltips), 4px only for checks (the checkbox's box; a radio is a circle), 12px for the segmented track, 16px for cards, menus, popovers, toasts and hover cards, 24px for dialogs, sheets, the phone drawer and the composer, a pill only for buttons, toggles (the segmented thumb, switches) and labels (chips, counts, status pills). Rows are never pills. Square corners set them all to 0; rounded moves each one step up."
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
