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
        machine="This computer"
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
            ? "Choose an agent installed on this computer."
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

const made = { provider: "devin", space: "personal", inTeam: false, name: "reviewer" } as const;
const prompt = [
  'Connect yourself to Concors as the bot "reviewer".',
  "Fetch https://api.concors.dev/api/v1/team/bot-setups/Zk3vQ8rT1mXw5yBn7cLd2pHs9fJg4aUe6oVi0tKqRzM and follow the steps it returns.",
  "The link works once and expires in 24 hours. Do not repeat any webhook secret or key in this chat.",
].join("\n");

/** The prompt path at each point: before copying, while the bot works, and when it gives up. */
export const CopyPrompt: StoryObj = {
  render: () => (
    <section aria-label="Prompt path" className={`${fieldStack} w-full max-w-md gap-ds-6 p-ds-4`}>
      {(["waiting", "joined", "expired"] as const).map((state) => (
        <ExternalSetup
          key={state}
          provider="devin"
          replies
          connect={{
            mode: "prompt",
            onMode: () => undefined,
            link: { ...made, id: state, prompt, copied: true, state, detail: null },
          }}
        />
      ))}
      <ExternalSetup
        provider="grok-bot"
        replies
        connect={{
          mode: "paste",
          onMode: () => undefined,
          link: {
            ...made,
            provider: "grok-bot",
            id: "manual",
            prompt,
            copied: true,
            state: "manual",
            detail: null,
          },
        }}
      />
    </section>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    // The waiting link's four steps come first, then the joined link's.
    const steps = page.getAllByRole("listitem");
    // A step the bot has not finished is not worded as finished.
    await expect(steps[1]).toHaveTextContent("Waiting for the bot to open the link");
    await expect(steps[6]).toHaveAttribute("data-status", "working");
    // The expired link's prompt is gone, so only the two live ones can be copied again.
    await expect(page.getAllByRole("button", { name: "Copy prompt" })).toHaveLength(2);
    await expect(page.getAllByLabelText("Prompt")).toHaveLength(2);
    await expect(page.getByRole("button", { name: "Copy a new prompt" })).toBeVisible();
    await expect(page.getByText("This link expired. Copy a new prompt.")).toBeVisible();
    await expect(page.getByText(/could not connect itself/)).toBeVisible();
    await expect(page.getByLabelText("Webhook key")).toBeVisible();
  },
};
