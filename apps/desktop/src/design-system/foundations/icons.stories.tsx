import type { Meta, StoryObj } from "@storybook/react-vite";
import * as lucide from "lucide-react";
import { Check, Plus, type LucideIcon } from "lucide-react";
import { expect } from "storybook/test";

import { StageIcon } from "@/team/parts";
import { PriorityIcon } from "@/team/task-meta";
import inventory from "../icon-inventory.json";
import { EMPTY_STATE_ICONS, ICON_COLORS, ICON_GROUPS, ICON_SIZES } from "../icons";
import { Page, Section } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = { title: "Foundations/Icons", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const byName = new Map(inventory.map((entry) => [entry.name, entry]));
const sizeLabel = (size: string) =>
  size === "inherits" ? "from its parent" : size === "prop" ? "set by its parent" : `${size}`;

export const Icons: Story = {
  render: () => (
    <Page
      title="Icons"
      lead="lucide-react is the one line icon set: one 1.5px stroke at every size, four sizes and a fifth for empty states, and colour from the text tokens or a status token. @react-symbols draws file types only. Bot avatars, provider and tool logos and the Concors mark are artwork, not icons."
    >
      <Section title="Sizes">
        {ICON_SIZES.map((size) => (
          <div key={size.token} className="flex items-center gap-ds-4" data-icon-size={size.px}>
            <span className="w-40 shrink-0 font-mono text-xs text-fg-secondary">
              {size.token} {size.px}
            </span>
            <span className="flex w-ds-8 shrink-0 justify-center">
              <Plus className={size.token} aria-hidden="true" />
            </span>
            <span className="text-[length:var(--text-ui)]">{size.use}</span>
          </div>
        ))}
      </Section>
      <Section title="One stroke at every size">
        <div className="flex items-end gap-ds-4" data-stroke-row="">
          {ICON_SIZES.map((size) => (
            <Check key={size.token} className={size.token} aria-hidden="true" />
          ))}
        </div>
      </Section>
      <Section title="Colours">
        {ICON_COLORS.map((color) => (
          <div key={color.token} className="flex items-center gap-ds-4">
            <span className="w-40 shrink-0 font-mono text-xs text-fg-secondary">{color.token}</span>
            <span className="flex gap-ds-2">
              {color.token === "text-status-*-mark" ? (
                [
                  "text-status-success-mark",
                  "text-status-warning-mark",
                  "text-status-danger-mark",
                  "text-status-info-mark",
                ].map((token) => (
                  <Check key={token} className={`size-ds-icon-md ${token}`} aria-hidden="true" />
                ))
              ) : (
                <Check className={`size-ds-icon-md ${color.token}`} aria-hidden="true" />
              )}
            </span>
            <span className="text-[length:var(--text-ui)]">{color.use}</span>
          </div>
        ))}
      </Section>
      <Section title="Task glyphs, drawn on the same 24 grid">
        <div className="flex items-center gap-ds-4" data-task-glyphs="">
          {(["backlog", "todo", "working", "review", "done"] as const).map((stage) => (
            <span key={stage} className="flex items-center gap-ds-1 text-xs text-fg-secondary">
              <StageIcon stage={stage} />
              {stage}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-ds-4 text-fg-secondary">
          {(["urgent", "high", "medium", "low", "none"] as const).map((priority) => (
            <span key={priority} className="flex items-center gap-ds-1 text-xs">
              <PriorityIcon priority={priority} />
              {priority}
            </span>
          ))}
        </div>
      </Section>
      {Object.entries(ICON_GROUPS).map(([group, names]) => (
        <Section key={group} title={group}>
          <div className="grid grid-cols-4 gap-ds-2" data-icon-group={group}>
            {names.map((name) => {
              // By any of lucide's names, so an older name such as Home still finds its icon.
              const Icon = (lucide as unknown as Record<string, LucideIcon | undefined>)[name];
              const entry = byName.get(name);
              return (
                <div
                  key={name}
                  data-icon={name}
                  className="flex min-w-0 items-center gap-ds-2 rounded-ds-sm bg-surface-raised p-ds-2"
                >
                  {Icon && (
                    <Icon className="size-ds-icon-md shrink-0 text-fg-primary" aria-hidden="true" />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium">{name}</span>
                    <span className="block truncate text-xs text-fg-secondary">
                      {entry?.sizes.map(sizeLabel).join(", ")}
                    </span>
                    <span className="block truncate font-mono text-[11px] text-fg-tertiary">
                      {entry?.colors.filter((color) => color !== "inherits").join(", ") ||
                        "inherits its text"}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </Section>
      ))}
      <Section title="Empty states: 32, and only here">
        <ul className="list-disc pl-ds-5 text-[length:var(--text-ui)] text-fg-secondary">
          {EMPTY_STATE_ICONS.map((icon) => (
            <li key={icon}>{icon}</li>
          ))}
        </ul>
      </Section>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    // Every icon the app uses is drawn here.
    for (const name of Object.values(ICON_GROUPS).flat())
      await expect(`${name} ${!!canvasElement.querySelector(`[data-icon="${name}"] svg`)}`).toBe(
        `${name} true`,
      );
    // The four sizes and the empty-state size, and one 1.5px stroke drawn without scaling at each.
    for (const size of ICON_SIZES) {
      const svg = canvasElement.querySelector(`[data-icon-size="${size.px}"] svg`);
      await expect(`${size.token} ${svg?.getBoundingClientRect().width}`).toBe(
        `${size.token} ${size.px}`,
      );
    }
    for (const path of canvasElement.querySelectorAll("[data-stroke-row] svg path")) {
      const style = getComputedStyle(path);
      await expect(`${style.strokeWidth} ${style.vectorEffect}`).toBe("1.5px non-scaling-stroke");
    }
    // The urgent mark sits on the circle's exact centre.
    const mark = canvasElement.querySelector<SVGGElement>("[data-urgent-mark]");
    const box = mark?.getBBox();
    if (!box) throw new Error("No urgent mark");
    await expect(box.x + box.width / 2).toBeCloseTo(12, 5);
    await expect(box.y + box.height / 2).toBeCloseTo(12, 5);
    await scrollsToEnd(canvasElement);
  },
};
