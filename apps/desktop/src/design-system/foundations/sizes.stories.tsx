import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus } from "lucide-react";
import { expect } from "storybook/test";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { primitive } from "../tokens";
import { Page, Section } from "./page";
import { scrollsToEnd } from "./scroll";

const meta: Meta = { title: "Foundations/Sizes", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const px = (value: string) => parseInt(value);

const STEPS = [
  {
    step: "sm",
    icon: "icon-sm",
    token: "control-sm",
    height: primitive.size["control-sm"],
    text: primitive.font.size[12],
    glyph: primitive.size["icon-sm"],
    use: "Inline and toolbar actions",
  },
  {
    step: "md",
    icon: "icon",
    token: "control",
    height: primitive.size.control,
    text: primitive.font.size[14],
    glyph: primitive.size["icon-md"],
    use: "The default",
  },
  {
    step: "lg",
    icon: "icon-lg",
    token: "control-lg",
    height: primitive.size["control-lg"],
    text: primitive.font.size[14],
    glyph: primitive.size["icon-md"],
    use: "Page actions, such as New task",
  },
  {
    step: "xl",
    icon: "icon-xl",
    token: "control-xl",
    height: primitive.size["control-xl"],
    text: primitive.font.size[16],
    glyph: primitive.size["icon-lg"],
    use: "Empty states and onboarding",
  },
] as const;

const FIELDS = [
  { size: "md", height: primitive.size.control, use: "The default field" },
  { size: "lg", height: primitive.size["control-lg"], use: "A field beside a page action" },
  { size: "xl", height: primitive.size["control-xl"], use: "The one large field, 16px text" },
] as const;

export const Sizes: Story = {
  render: () => (
    <Page
      title="Sizes"
      lead="Buttons and fields share one scale: sm 24, md 28 (the default), lg 32 and xl 40. Icon-only buttons are squares of the same heights. Buttons are pills and their labels stay on one line, truncating with an ellipsis. The composer keeps its own size."
    >
      <Section title="Buttons">
        {STEPS.map((step) => (
          <div key={step.step} className="flex items-center gap-ds-4" data-size-step={step.step}>
            <span className="w-64 shrink-0 font-mono text-xs text-fg-secondary">
              {step.step} {px(step.height)}, text {px(step.text)}, icon {px(step.glyph)}
            </span>
            <Button size={step.step}>
              <Plus aria-hidden="true" />
              New task
            </Button>
            <Button size={step.icon} variant="secondary" aria-label={`Add (${step.step})`}>
              <Plus aria-hidden="true" />
            </Button>
            <span className="text-[length:var(--text-ui)] text-fg-secondary">{step.use}</span>
          </div>
        ))}
      </Section>
      <Section title="Fields">
        {FIELDS.map((field) => (
          <div key={field.size} className="flex items-center gap-ds-4" data-field-step={field.size}>
            <span className="w-64 shrink-0 font-mono text-xs text-fg-secondary">
              {field.size} {px(field.height)}
            </span>
            <Input size={field.size} aria-label={`Field (${field.size})`} placeholder="Search" />
            <span className="w-64 shrink-0 text-[length:var(--text-ui)] text-fg-secondary">
              {field.use}
            </span>
          </div>
        ))}
      </Section>
      <Section title="Truncation">
        <div className="w-48">
          <Button size="md" variant="secondary">
            Update and restart to install the new version
          </Button>
        </div>
      </Section>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    for (const step of STEPS) {
      const row = canvasElement.querySelector(`[data-size-step="${step.step}"]`);
      const [text, icon] = row?.querySelectorAll<HTMLElement>("[data-slot=button]") ?? [];
      if (!text || !icon) throw new Error(`No ${step.step} buttons`);
      await expect(`${step.step} ${text.getBoundingClientRect().height}px`).toBe(
        `${step.step} ${step.height}`,
      );
      await expect(`${step.step} ${getComputedStyle(text).fontSize}`).toBe(
        `${step.step} ${step.text}`,
      );
      const box = icon.getBoundingClientRect();
      await expect(`${step.icon} ${box.width}x${box.height}`).toBe(
        `${step.icon} ${px(step.height)}x${px(step.height)}`,
      );
      await expect(
        `${step.icon} ${icon.querySelector("svg")?.getBoundingClientRect().width}px`,
      ).toBe(`${step.icon} ${step.glyph}`);
    }
    for (const field of FIELDS) {
      const input = canvasElement.querySelector<HTMLElement>(
        `[data-field-step="${field.size}"] input`,
      );
      await expect(`${field.size} ${input?.getBoundingClientRect().height}px`).toBe(
        `${field.size} ${field.height}`,
      );
    }
    await scrollsToEnd(canvasElement);
  },
};
