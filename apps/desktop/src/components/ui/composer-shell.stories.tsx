import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus } from "lucide-react";
import { useState } from "react";
import { expect, fn } from "storybook/test";

import { Button } from "./button";
import { composerGaps } from "./composer-gaps";
import { ComposerShell } from "./composer-shell";

const meta: Meta<{ onSend: () => void }> = {
  title: "UI/Composer shell",
  args: { onSend: fn() },
};
export default meta;
type Story = StoryObj<{ onSend: () => void }>;

function Example({ onSend, initial = "" }: { onSend: () => void; initial?: string }) {
  const [text, setText] = useState(initial);
  return (
    <div className="w-[560px] bg-surface p-6">
      <ComposerShell
        canSend={!!text.trim()}
        onSend={onSend}
        controls={
          <Button variant="ghost" size="icon" aria-label="Attach">
            <Plus aria-hidden="true" />
          </Button>
        }
      >
        <textarea
          aria-label="Message"
          placeholder="Message Codex"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={1}
          className="block min-h-[20px] w-full resize-none bg-transparent text-sm outline-none placeholder:text-fg-tertiary"
        />
      </ComposerShell>
    </div>
  );
}

/** Empty: the send button waits, disabled, in neutral grey. */
export const Empty: Story = {
  render: ({ onSend }) => <Example onSend={onSend} />,
  play: async ({ canvas }) => {
    const send = canvas.getByRole("button", { name: "Send message" });
    await expect(send).toBeDisabled();
    await expect(getComputedStyle(send).backgroundColor).not.toBe("rgb(251, 255, 83)");
  },
};

/**
 * The inner gaps, to what is seen: the capitals' top, the first letter and the first glyph, and the
 * bottom of the tools' icons. Each is 16, and none differs from another by more than 1. The send
 * button's circle is as far from the right as from the bottom.
 */
export const EvenGaps: Story = {
  render: ({ onSend }) => (
    <>
      <Example onSend={onSend} />
      <Example onSend={onSend} initial="Run the tests again" />
    </>
  ),
  play: async ({ canvasElement }) => {
    await document.fonts.ready;
    for (const form of canvasElement.querySelectorAll("form")) {
      const { top, text, glyph, bottom, sendRight, sendBottom, between, height } =
        composerGaps(form);
      const gaps = [top, text, glyph, bottom];
      for (const gap of gaps) await expect(Math.abs(gap - 16)).toBeLessThanOrEqual(1);
      await expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
      await expect([between, height]).toEqual([8, 71]);
      await expect(Math.abs(sendRight - sendBottom)).toBeLessThanOrEqual(1);
    }
  },
};

/** With a draft: the ink send button with a white arrow (white with ink in dark). */
export const WithDraft: Story = {
  render: ({ onSend }) => <Example onSend={onSend} initial="Run the tests again" />,
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Send message" }));
    await expect(args.onSend).toHaveBeenCalledOnce();
  },
};

const edge = (element: HTMLElement) => {
  const form = element.closest("form");
  return form ? getComputedStyle(form).boxShadow : "";
};

/** Focused by a click or by the app (a chat just opened): the edge does not change. */
export const Focused: Story = {
  render: ({ onSend }) => <Example onSend={onSend} />,
  play: async ({ canvas, userEvent }) => {
    const message = canvas.getByRole("textbox", { name: "Message" });
    const before = edge(message);
    await userEvent.click(message);
    await expect(message).toHaveFocus();
    await expect(edge(message)).toBe(before);
  },
};

/** Focused from the keyboard (Tab): still the same edge; the caret shows focus. */
export const KeyboardFocus: Story = {
  render: ({ onSend }) => <Example onSend={onSend} />,
  play: async ({ canvas, userEvent }) => {
    const message = canvas.getByRole("textbox", { name: "Message" });
    const before = edge(message);
    await userEvent.tab();
    await expect(message).toHaveFocus();
    await expect(edge(message)).toBe(before);
  },
};
