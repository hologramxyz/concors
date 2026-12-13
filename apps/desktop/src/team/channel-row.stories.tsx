import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";

import { TeamConversations } from "./sidebar";
import { TeamContext } from "./state";
import { ids, storyTeam } from "./story-fixtures";

const meta: Meta = { title: "Team/Channel row" };
export default meta;
type Story = StoryObj;

/**
 * The sidebar's agents, channels and direct messages, as SidebarItem rows: 36px, a pill. The open
 * channel is the selected pill (ink in light, a lighter grey with white text in dark); an unread
 * one is medium weight with an ink dot; a starred one has a filled star; one with a draft, a pencil.
 */
export const Rows: Story = {
  render: () => (
    <TeamContext.Provider
      value={storyTeam({ current: ids.design, starred: [ids.releases, ids.leads] })}
    >
      <nav aria-label="Team" className="flex w-(--sidebar-width) flex-col gap-ds-4 bg-canvas p-2">
        <TeamConversations active />
      </nav>
    </TeamContext.Provider>
  ),
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement);
    const open = nav.getByRole("button", { name: "design" });
    await expect(open).toHaveAttribute("aria-current", "page");
    await expect(open.getBoundingClientRect().height).toBe(36);
    await expect(getComputedStyle(open).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    const unread = nav.getByRole("button", { name: "general" });
    await expect(unread).toHaveAttribute("data-unread", "true");
    await expect(getComputedStyle(unread).fontWeight).toBe("500");
    const plain = nav.getByRole("button", { name: "leads" });
    await expect(getComputedStyle(plain).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  },
};
