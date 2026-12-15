import type { Meta, StoryObj } from "@storybook/react-vite";
import { Paperclip } from "lucide-react";
import { useState } from "react";
import { expect, fn } from "storybook/test";

import { Button } from "./button";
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
            <Paperclip aria-hidden="true" />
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
    // 12, one line (20), 8, the tools (28), 12; the text starts at the first tool's icon.
    const form = send.closest("form") as HTMLElement;
    await expect(form.getBoundingClientRect().height).toBe(80);
    const text = canvas.getByRole("textbox", { name: "Message" }).getBoundingClientRect();
    const icon = canvas.getByRole("button", { name: "Attach" }).querySelector("svg");
    await expect([icon?.getBoundingClientRect().left, icon?.getBoundingClientRect().width]).toEqual([
      text.left,
      16,
    ]);
    await expect(text.left).toBe(form.getBoundingClientRect().left + 12);
    await expect(getComputedStyle(send).backgroundColor).not.toBe("rgb(251, 255, 83)");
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
