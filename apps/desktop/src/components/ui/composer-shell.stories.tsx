import type { Meta, StoryObj } from "@storybook/react-vite";
import { Brain, Mic, Plus } from "lucide-react";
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
          <>
            <Button variant="ghost" size="icon" aria-label="Attach">
              <Plus aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" className="text-xs">
              <Brain aria-hidden="true" />
              Default (high)
            </Button>
            <Button variant="ghost" size="icon" aria-label="Start dictation" className="ml-auto">
              <Mic aria-hidden="true" />
            </Button>
          </>
        }
      >
        <textarea
          aria-label="Message"
          placeholder="Message Codex"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={1}
          className="block ds-composer-text w-full resize-none bg-transparent text-sm outline-none placeholder:text-fg-tertiary"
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
 * The inner gaps, read off the pixels of a screenshot: from the composer's edge to the top of the
 * text, to the left of the text and of the first glyph, and to the lowest row of the glyphs. None
 * differs from another by more than 1. The send button's circle is as far from the right as from
 * the bottom. Storybook itself takes no screenshots, so there the story only shows the two.
 */
export const EvenGaps: Story = {
  render: ({ onSend }) => (
    <>
      <Example onSend={onSend} />
      <Example onSend={onSend} initial="Run the tests again" />
    </>
  ),
  play: async ({ canvasElement }) => {
    const { __STORYBOOK_SCREENSHOT__: screenshot } = globalThis as {
      __STORYBOOK_SCREENSHOT__?: () => Promise<string>;
    };
    if (!screenshot) return;
    await document.fonts.ready;
    const png = await screenshot();
    for (const form of canvasElement.querySelectorAll("form")) {
      const gaps = await composerGaps(form, png);
      const sides = [gaps.top, gaps.text, gaps.glyph, gaps.bottom];
      await expect(Math.max(...sides) - Math.min(...sides)).toBeLessThanOrEqual(1);
      await expect(gaps.between).toBeGreaterThanOrEqual(8);
      await expect(gaps.height).toBe(99);
      await expect(Math.abs(gaps.sendRight - gaps.sendBottom)).toBeLessThanOrEqual(0.5);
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
