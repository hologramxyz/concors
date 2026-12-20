import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, within } from "storybook/test";
import { fieldHelp, fieldStack } from "@/components/ui/form-field";
import { BotRuntimeChoice } from "./bot-runtime";
import type { ExternalProvider } from "./external-provider";
import { ExternalSetup } from "./external-setup";
import { TeamContext } from "./state";
import { storyTeam } from "./story-fixtures";
import { useBotRuntime } from "./use-bot-runtime";

const meta: Meta = { title: "Team/Personal bot setup" };
export default meta;

function ProviderPicker() {
  const runtime = useBotRuntime(undefined, true);
  const [external, setExternal] = useState<ExternalProvider | null>("devin");
  return (
    <section aria-label="New personal bot" className={`${fieldStack} w-full max-w-md p-ds-4`}>
      <h2 className="text-ui font-semibold">New personal bot</h2>
      <p className={fieldHelp}>Preview only. Connection fields are disabled.</p>
      <BotRuntimeChoice runtime={runtime} external={external} onExternal={setExternal} />
      {external ? (
        <fieldset disabled aria-label="Connection settings" className="min-w-0">
          <ExternalSetup provider={external} />
        </fieldset>
      ) : (
        <p className={fieldHelp}>
          {runtime.own
            ? "Choose an agent installed on your computer."
            : "Choose a managed model and pay with bot credits."}
        </p>
      )}
    </section>
  );
}

export const Providers: StoryObj = {
  render: () => (
    <TeamContext.Provider value={storyTeam()}>
      <ProviderPicker />
    </TeamContext.Provider>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByRole("radio", { name: "Devin" })).toBeChecked();
    await expect(page.getByLabelText("Devin API key")).toBeDisabled();
    await expect(page.getByRole("radio", { name: "Grok Bot" })).toBeEnabled();
  },
};
