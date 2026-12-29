import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { SignedInAuth } from "@/auth/auth-state";
import { ShortcutProvider } from "@/shortcuts/provider";
import { TeamContext } from "@/team/state";
import { ids, storyTeam } from "@/team/story-fixtures";
import { AccountMenu } from "./account-menu";

const meta: Meta = {
  title: "Shell/Account menu",
  // The menu is left open, so Radix's focus guards are what the rule sees.
  parameters: {
    layout: "fullscreen",
    a11y: { config: { rules: [{ id: "aria-hidden-focus", enabled: false }] } },
  },
};
export default meta;
type Story = StoryObj;

const auth = {
  status: "signed-in",
  user: { id: ids.you, name: "Riley Park", email: "riley@example.com", image: null },
  organizations: [],
  session: { activeOrganizationId: null },
} as unknown as SignedInAuth;

const show = (personal: boolean) => () => (
  <ShortcutProvider>
    <TeamContext.Provider value={storyTeam({ personal })}>
      <nav
        aria-label="Primary"
        className="flex h-screen w-(--sidebar-width) flex-col justify-end bg-canvas p-ds-2"
      >
        <AccountMenu auth={auth} onSignOut={fn()} onSignIn={fn()} onOpenSettings={fn()} />
      </nav>
    </TeamContext.Provider>
  </ShortcutProvider>
);
const open = async (canvasElement: HTMLElement) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Account: Riley Park" }));
  return within(await within(document.body).findByRole("menu"));
};

export const Personal: Story = {
  render: show(true),
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement);
    await expect(menu.queryByText("Sam Okafor")).toBeNull();
    await expect(menu.queryByText("3 members")).toBeNull();
    await waitFor(() =>
      expect(menu.getByRole("menuitem", { name: "Invite people" })).toBeVisible(),
    );
  },
};

export const InATeam: Story = {
  render: show(false),
  play: async ({ canvasElement }) => {
    const menu = await open(canvasElement);
    await waitFor(() => expect(menu.getByText("3 members")).toBeVisible());
    await expect(menu.getByText("Sam Okafor")).toBeVisible();
  },
};
