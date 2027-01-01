import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { TeamSettings } from "./forms";
import { TeamContext } from "./state";
import { ids, storyTeam, view } from "./story-fixtures";

const meta: Meta = { title: "Team/Team settings", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const invites = [{ id: "invite", email: "noor@example.com", canRevoke: false }];

const show =
  (personal: boolean, over: Partial<ReturnType<typeof storyTeam>> = {}) =>
  () => {
    const team = storyTeam({ personal });
    const data = { ...team.data, data: { ...view, invites } } as unknown as typeof team.data;
    // No models to choose from, so a bot's is only named.
    const home = {
      ...team.home,
      data: { ...team.home.data, models: [] },
    } as unknown as typeof team.home;
    return (
      <TeamContext.Provider value={{ ...team, data, home, ...over }}>
        <main className="min-h-screen bg-surface p-ds-6">
          <div className="mx-auto max-w-3xl">
            <TeamSettings />
          </div>
        </main>
      </TeamContext.Provider>
    );
  };

/** Nothing of the account's team: it is managed from its own workspace. */
export const Personal: Story = {
  render: show(true),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByRole("button", { name: "New team" })).toBeVisible();
    await expect(page.queryByText("Members")).toBeNull();
    await expect(page.queryByText("Sam Okafor")).toBeNull();
    await expect(page.queryByRole("button", { name: "Send invite" })).toBeNull();
    await expect(page.queryByText("@scout")).toBeNull();
    await expect(page.queryByDisplayValue("Northwind")).toBeNull();
  },
};

export const InATeam: Story = {
  render: show(false),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await expect(page.getByText("Sam Okafor")).toBeVisible();
    await expect(page.getByText("noor@example.com")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send invite" })).toBeVisible();
    await expect(page.getByText("@scout")).toBeVisible();
    await expect(page.getByDisplayValue("Northwind")).toBeVisible();
  },
};

/** Opened over a private bot's chat, a team bot can still be shared. */
export const SharingOverPrivateChat: Story = {
  render: show(false, {
    solo: { id: "private", name: "Personal", owner: ids.you },
    place: { section: "room", room: "private-chat", solo: true },
  }),
  play: async ({ canvasElement, userEvent }) => {
    const [sharing] = within(canvasElement).getAllByRole("button", { name: "Sharing" });
    if (!sharing) throw new Error("No bot to share");
    await userEvent.click(sharing);
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog");
    await expect(within(dialog).getByRole("combobox", { name: "Direct messages" })).toBeVisible();
  },
};
