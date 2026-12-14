import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { expect } from "storybook/test";

import { LAYOUT_COMPACT_BELOW, resolveLayout } from "../tokens";
import { Page, Section } from "./page";

const meta: Meta = {
  title: "Foundations/Layout",
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj;

const L = resolveLayout();
const px = (value: string) => parseInt(value);
/** The diagram draws a 1440 by 900 window at half size. */
const SCALE = 0.5;
const WINDOW = { width: 1440, height: 520 };
const s = (value: number) => value * SCALE;

const WIDTHS: { name: string; token: string; width: number | null; use: string }[] = [
  {
    name: "Narrow",
    token: "max-w-ds-narrow, or max-w-ds-narrow-page with its own gutters",
    width: px(L.narrow),
    use: "Settings pages and forms",
  },
  {
    name: "Reading",
    token: "max-w-ds-reading",
    width: px(L.reading),
    use: "Every conversation and its composer; row lists such as Pull requests and Artifacts",
  },
  {
    name: "Full",
    token: "gutters only",
    width: null,
    use: "The Tasks board and tables",
  },
];

const ROLES: { name: string; token: string; value: string; use: string }[] = [
  { name: "Control", token: "ds-control", value: L["space-control"], use: "Inside a control" },
  {
    name: "Related",
    token: "ds-related",
    value: L["space-related"],
    use: "Between related items",
  },
  {
    name: "Group",
    token: "ds-group",
    value: L["space-group"],
    use: "Between groups, and a card's padding",
  },
  {
    name: "Section",
    token: "ds-section",
    value: L["space-section"],
    use: "Between sections",
  },
  {
    name: "Empty",
    token: "ds-empty",
    value: L["space-empty"],
    use: "Above a page-level empty state",
  },
];

/** A measurement label on the diagram. */
function Note({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`absolute font-mono text-[11px] leading-[16px] whitespace-nowrap text-fg-secondary ${className ?? ""}`}
    >
      {children}
    </span>
  );
}

/** One window: the sidebar, the page header row and a content column of the given width. */
function Frame({ width, name }: { width: number | null; name: string }) {
  const sidebar = px(L.sidebar);
  const gutter = px(L.gutter);
  const header = px(L.header);
  const area = WINDOW.width - sidebar;
  const column = width === null ? area - 2 * gutter : Math.min(width, area - 2 * gutter);
  const left = (area - column) / 2;
  return (
    <figure className="flex flex-col gap-ds-2" data-layout-frame={name}>
      <div
        className="relative overflow-hidden rounded-ds-sm bg-canvas ring-1 ring-border-default"
        style={{ width: s(WINDOW.width), height: s(WINDOW.height) }}
      >
        <div
          className="absolute inset-y-0 left-0 bg-surface-sunken"
          style={{ width: s(sidebar) }}
          data-layout-part="sidebar"
        >
          <Note className="top-ds-2 left-ds-2">sidebar {sidebar}</Note>
        </div>
        <div className="absolute inset-y-0 right-0 bg-surface" style={{ left: s(sidebar) }}>
          <div
            className="absolute inset-x-0 top-0 flex items-center border-b border-border-default"
            style={{ height: s(header), paddingLeft: s(gutter) }}
            data-layout-part="header"
          >
            <span className="text-[length:var(--ds-page-title-size)] leading-none font-medium">
              Title
            </span>
            <Note className="right-ds-2">header {header}, title 16</Note>
          </div>
          <div
            className="absolute bg-[repeating-linear-gradient(45deg,var(--ds-fill-active)_0_4px,transparent_4px_8px)]"
            style={{ top: s(header), bottom: 0, left: 0, width: s(gutter) }}
            data-layout-part="gutter"
          />
          <div
            className="absolute bg-[repeating-linear-gradient(45deg,var(--ds-fill-active)_0_4px,transparent_4px_8px)]"
            style={{ top: s(header), bottom: 0, right: 0, width: s(gutter) }}
          />
          <div
            className="absolute rounded-ds-sm bg-surface-raised ring-1 ring-border-default"
            style={{
              top: s(header + gutter),
              bottom: s(gutter),
              left: s(left),
              width: s(column),
            }}
            data-layout-part="column"
          >
            <Note className="top-ds-2 left-1/2 -translate-x-1/2">
              {width === null ? "full width" : `${name.toLowerCase()} ${width}`}
            </Note>
          </div>
          <Note className="bottom-ds-1 left-ds-1">gutter {gutter}</Note>
        </div>
      </div>
    </figure>
  );
}

export const Layout: Story = {
  render: () => (
    <Page
      title="Layout"
      lead={`The page frame every screen shares: a ${L.sidebar} sidebar, a ${L.header} header row with the 16px page title, and a ${L.gutter} gutter (${L["gutter-compact"]} under ${LAYOUT_COMPACT_BELOW}px wide). Content takes one of three widths, centred in the area left of any side panel. Drawn at half size.`}
    >
      {WIDTHS.map((width) => (
        <Section key={width.name} title={`${width.name}: ${width.use}`}>
          <p className="font-mono text-xs text-fg-secondary">
            {width.token}
            {width.width === null ? "" : ` (${width.width}px)`}
          </p>
          <Frame width={width.width} name={width.name} />
        </Section>
      ))}
      <Section title="Spacing roles, on the 4px scale">
        {ROLES.map((role) => (
          <div key={role.name} className="flex items-center gap-ds-4" data-layout-role={role.name}>
            <span className="w-40 shrink-0 font-mono text-xs text-fg-secondary">
              {role.token} {role.value}
            </span>
            <span className="flex w-ds-12 shrink-0">
              <span className="h-ds-4 bg-fg-primary" style={{ width: role.value }} />
            </span>
            <span className="text-[length:var(--text-ui)]">
              {role.name}: {role.use}
            </span>
          </div>
        ))}
      </Section>
      <Section title="Board">
        <p className="text-[length:var(--text-ui)] text-fg-secondary">
          Columns at least {L["board-column"]} wide, {L["board-gap"]} apart (min-w-ds-board-column,
          gap-ds-board-gap), inside the gutters. Drawn at half size.
        </p>
        <div className="flex" style={{ gap: s(px(L["board-gap"])) }} data-layout-part="board">
          {["Backlog", "Todo", "In progress"].map((name) => (
            <div
              key={name}
              className="flex h-ds-12 shrink-0 items-start rounded-ds-sm bg-surface-raised p-ds-1 text-xs ring-1 ring-border-default"
              style={{ width: s(px(L["board-column"])) }}
            >
              {name}
            </div>
          ))}
        </div>
      </Section>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    // The stylesheet's variables are the tokens the page shows.
    const root = getComputedStyle(document.documentElement);
    // Under the compact width the gutter is the compact one, as on a narrow window.
    const compact = window.innerWidth < LAYOUT_COMPACT_BELOW;
    for (const [name, token] of Object.entries(L)) {
      const value = name === "gutter" && compact ? L["gutter-compact"] : token;
      const css = root.getPropertyValue(`--ds-layout-${name}`).trim();
      const probe = document.createElement("div");
      probe.style.width = css;
      canvasElement.append(probe);
      await expect(`${name} ${getComputedStyle(probe).width}`).toBe(`${name} ${value}`);
      probe.remove();
    }
    const frames = canvasElement.querySelectorAll("[data-layout-frame]");
    await expect(frames).toHaveLength(3);
    const reading = canvasElement.querySelector(
      "[data-layout-frame=Reading] [data-layout-part=column]",
    );
    await expect(reading?.getBoundingClientRect().width).toBe(px(L.reading) * SCALE);
  },
};
