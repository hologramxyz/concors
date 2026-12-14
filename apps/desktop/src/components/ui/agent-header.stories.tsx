import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { BotAvatar } from "@/team/avatars";
import { AgentHeader } from "./agent-header";

const meta = {
  title: "UI/Agent header",
  component: AgentHeader,
  args: {
    avatar: <BotAvatar name="scout" size={56} />,
    name: "scout",
  },
  decorators: [
    (Story) => (
      // A conversation's page, gutters included, with its first message under the header.
      <div className="w-[880px] max-w-full bg-surface px-ds-gutter text-fg-primary">
        <Story />
        <p data-first-message="" className="mx-auto max-w-ds-reading text-ui">
          What is in review right now?
        </p>
      </div>
    ),
  ],
  parameters: { layout: "padded" },
} satisfies Meta<typeof AgentHeader>;

export default meta;

/** The longest bot name (api-client's botName: a letter and up to 30 more). */
const LONGEST = "release-notes-and-changelog-bot";
type Story = StoryObj<typeof meta>;

async function checkFrame(canvasElement: HTMLElement) {
  const header = canvasElement.querySelector<HTMLElement>("[data-agent-header]");
  const name = canvasElement.querySelector<HTMLElement>("[data-agent-name]");
  const avatar = canvasElement.querySelector<HTMLElement>("[data-bot-avatar]");
  const first = canvasElement.querySelector<HTMLElement>("[data-first-message]");
  if (!header || !name || !avatar || !first) throw new Error("The header is incomplete");
  const box = header.getBoundingClientRect();
  // Centred in the 768 reading column.
  await expect(box.width).toBeLessThanOrEqual(768);
  const centre = box.left + box.width / 2;
  for (const part of [avatar, name]) {
    const b = part.getBoundingClientRect();
    await expect(Math.abs(b.left + b.width / 2 - centre)).toBeLessThanOrEqual(1);
  }
  // The name: a 28px elevated pill with the 14px label, overlapping the avatar's base.
  const style = getComputedStyle(name);
  await expect(style.fontSize).toBe("14px");
  await expect(name.getBoundingClientRect().height).toBe(28);
  await expect(style.borderTopLeftRadius).toBe("999px");
  await expect(style.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  await expect(style.boxShadow).not.toBe("none");
  await expect(name.getBoundingClientRect().top).toBeLessThan(
    avatar.getBoundingClientRect().bottom,
  );
  await expect(avatar.getBoundingClientRect().width).toBe(56);
  const last = canvasElement.querySelector<HTMLElement>("[data-agent-attention]") ?? name;
  await expect(
    Math.round(first.getBoundingClientRect().top - last.getBoundingClientRect().bottom),
  ).toBe(32);
  return { header, name };
}

/** An agent's conversation with nothing waiting: its avatar and its name. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    await checkFrame(canvasElement);
    await expect(canvasElement.querySelector("[data-agent-attention]")).toBeNull();
  },
};

/** Something needs the person: the attention pill, yellow with ink, under the name. */
export const WithAttention: Story = {
  args: { attention: "Needs you 2" },
  play: async ({ canvasElement }) => {
    const { name } = await checkFrame(canvasElement);
    const pill = canvasElement.querySelector<HTMLElement>("[data-agent-attention]");
    if (!pill) throw new Error("No attention pill");
    const root = getComputedStyle(document.documentElement);
    const probe = (variable: string) => {
      const element = document.createElement("span");
      element.style.color = root.getPropertyValue(variable);
      canvasElement.append(element);
      const color = getComputedStyle(element).color;
      element.remove();
      return color;
    };
    await expect(getComputedStyle(pill).backgroundColor).toBe(probe("--ds-attention"));
    await expect(getComputedStyle(pill).color).toBe(probe("--ds-text-on-attention"));
    await expect(getComputedStyle(pill).borderTopLeftRadius).toBe("999px");
    await expect(
      Math.round(pill.getBoundingClientRect().top - name.getBoundingClientRect().bottom),
    ).toBe(8);
  },
};

/** The longest name a bot can have (31 characters) stays on one line and truncates. */
export const LongName: Story = {
  args: { name: LONGEST },
  decorators: [
    (Story) => (
      // A narrow pane, such as a phone's: the longest name truncates on one line.
      <div className="w-[200px]">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const { name } = await checkFrame(canvasElement);
    const label = name.querySelector("span");
    if (!label) throw new Error("No label");
    await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    await expect(name.getBoundingClientRect().height).toBe(28);
  },
};

/** Every state, for review. */
export const States: Story = {
  decorators: [],
  render: () => (
    <div className="flex w-[880px] max-w-full flex-col gap-ds-section bg-surface px-ds-gutter text-fg-primary">
      <AgentHeader avatar={<BotAvatar name="scout" size={56} />} name="scout" />
      <AgentHeader
        avatar={<BotAvatar name="scout" size={56} />}
        name="scout"
        attention="Needs you 2"
      />
      <AgentHeader avatar={<BotAvatar name="release-keeper" size={56} />} name={LONGEST} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll("[data-agent-header]")).toHaveLength(3);
  },
};
