import type { Meta, StoryObj } from "@storybook/react-vite";

import { CountMark } from "./count-mark";

const meta: Meta = { title: "UI/Count mark" };
export default meta;
type Story = StoryObj;

/** The yellow Needs-you count (attention) and a neutral count, at one, two and three digits. */
export const Tones: Story = {
  render: () => (
    <div className="flex flex-col gap-3 bg-surface p-4">
      {(["needs-you", "neutral"] as const).map((tone) => (
        <div key={tone} className="flex items-center gap-2 text-[length:var(--text-ui)]">
          <span className="w-20 text-fg-secondary">{tone}</span>
          {[3, 12, 128].map((count) => (
            <CountMark key={count} count={count} tone={tone} label="items" />
          ))}
        </div>
      ))}
    </div>
  ),
};
