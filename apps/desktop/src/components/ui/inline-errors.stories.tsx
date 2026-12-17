import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";

import { Button } from "./button";
import { InlineError, InlineErrorForm } from "./inline-errors";
import { Input } from "./input";
import { Textarea } from "./textarea";

const meta = {
  title: "UI/Inline errors",
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const submitted = fn();

/**
 * A required field left empty: on submit, the browser's own message in 12px danger text under the
 * field and the danger edge, in place of its bubble. Only the first failing field is reported, as
 * the bubble does; typing clears it, and the form submits only once every check passes.
 */
export const EmptyRequiredField: Story = {
  render: () => (
    <InlineErrorForm
      className="grid max-w-sm gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submitted();
      }}
    >
      <div className="grid gap-1.5 text-ui">
        <label className="grid gap-ds-2">
          Bot name
          <Input required name="name" placeholder="chief" />
        </label>
        <InlineError name="name" />
      </div>
      <div className="grid gap-1.5 text-ui">
        <label className="grid gap-ds-2">
          Responsibilities
          <Textarea required name="instructions" placeholder="Track release blockers" />
        </label>
        <InlineError name="instructions" />
      </div>
      <Button type="submit" className="justify-self-end">
        Create bot
      </Button>
    </InlineErrorForm>
  ),
  play: async ({ canvas, userEvent }) => {
    submitted.mockClear();
    const name = canvas.getByRole<HTMLInputElement>("textbox", { name: "Bot name" });
    const instructions = canvas.getByRole("textbox", { name: "Responsibilities" });
    await userEvent.click(canvas.getByRole("button", { name: "Create bot" }));
    // The first failing field: its message, in the browser's words, and focus.
    const wording = name.validationMessage;
    await expect(wording).not.toBe("");
    const message = await canvas.findByText(wording);
    await expect(message.tagName).toBe("P");
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toHaveAccessibleDescription(wording);
    await expect(name).toHaveFocus();
    await expect(getComputedStyle(message).fontSize).toBe("12px");
    await expect(instructions).not.toHaveAttribute("aria-invalid");
    await expect(submitted).not.toHaveBeenCalled();
    // Typing clears it; the next submit reports the next field.
    await userEvent.type(name, "scout");
    await waitFor(() => expect(name).not.toHaveAttribute("aria-invalid"));
    await expect(canvas.queryByText(wording)).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Create bot" }));
    await expect(instructions).toHaveAttribute("aria-invalid", "true");
    await expect(instructions).toHaveFocus();
    await userEvent.type(instructions, "Watch the release");
    await userEvent.click(canvas.getByRole("button", { name: "Create bot" }));
    await expect(submitted).toHaveBeenCalledTimes(1);
  },
};
