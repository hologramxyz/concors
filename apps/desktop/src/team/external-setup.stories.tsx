import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, waitFor, within } from "storybook/test";
import { fieldHelp, fieldStack } from "@/components/ui/form-field";
import { BotRuntimeChoice } from "./bot-runtime";
import { type Runner } from "./bot-runners";
import { ExternalSetup } from "./external-setup";

const meta: Meta = { title: "Team/Personal bot setup" };
export default meta;

function ProviderPicker() {
  const [runner, setRunner] = useState<Runner>("devin");
  return (
    <section aria-label="New bot" className={`${fieldStack} w-full max-w-md p-ds-4`}>
      <h2 className="text-ui font-semibold">New bot</h2>
      <p className={fieldHelp}>Preview only. Connection fields are disabled.</p>
      <BotRuntimeChoice
        runner={runner}
        options={["cloud", "local", "devin", "grok-bot"]}
        onChange={setRunner}
      />
      {runner === "devin" || runner === "grok-bot" ? (
        <fieldset disabled aria-label="Connection settings" className="min-w-0">
          <ExternalSetup provider={runner} />
        </fieldset>
      ) : (
        <p className={fieldHelp}>
          {runner === "local"
            ? "Choose an agent installed on your computer."
            : "Uses Concors credits."}
        </p>
      )}
    </section>
  );
}

export const Providers: StoryObj = {
  render: () => <ProviderPicker />,
  play: async ({ canvasElement, userEvent }) => {
    const page = within(canvasElement);
    const select = page.getByRole("combobox", { name: "Runs on" });
    await expect(select).toHaveTextContent("Devin");
    await expect(page.getByLabelText("Devin API key")).toBeDisabled();
    await userEvent.click(select);
    const listbox = await within(canvasElement.ownerDocument.body).findByRole("listbox");
    await userEvent.click(within(listbox).getByRole("option", { name: "Grok Bot" }));
    await expect(page.getByLabelText("Webhook key")).toBeDisabled();
    // Radix marks the menu closed before its exit animation returns the form
    // to the accessibility tree. Wait for this specific portal to unmount.
    await waitFor(() => expect(listbox.isConnected).toBe(false), { timeout: 5000 });
    await expect(page.getByRole("combobox", { name: "Runs on" })).toHaveTextContent("Grok Bot");
  },
};
