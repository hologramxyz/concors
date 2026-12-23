import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, spyOn, waitFor, within } from "storybook/test";
import { api } from "@/auth/api";
import { ManagedBotRename } from "./rename-bot";
import { ids, view } from "./story-fixtures";

const meta: Meta = {
  title: "Team/Rename bot",
  beforeEach() {
    const command = spyOn(api, "teamCommand")
      .mockRejectedValueOnce(new Error("That name is already taken."))
      .mockResolvedValue({ id: ids.bot });
    return () => command.mockRestore();
  },
};
export default meta;

const refresh = fn(() => Promise.resolve());
const sample = view.bots[0];
if (!sample) throw new Error("Missing bot fixture");
const bot = { ...sample, externalProvider: "devin" as const };

export const ExternalOwner: StoryObj = {
  render: () => (
    <div className="flex items-center gap-ds-2">
      <span>{bot.name}</span>
      <ManagedBotRename bot={bot} user={ids.you} teamId="studio" refresh={refresh} />
      <ManagedBotRename bot={bot} user={ids.sam} teamId="studio" refresh={refresh} />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    // Only the owner has a trigger.
    await userEvent.click(canvas.getByRole("button", { name: "Rename bot" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Rename bot" }));
    const name = dialog.getByRole("textbox", { name: "Bot name" });
    await userEvent.clear(name);
    await userEvent.type(name, "writer");
    await userEvent.click(dialog.getByRole("button", { name: "Save name" }));
    await expect(await dialog.findByRole("alert")).toHaveTextContent("already taken");
    await expect(refresh).not.toHaveBeenCalled();
    await userEvent.clear(name);
    await userEvent.type(name, "Patch-Check{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await expect(api.teamCommand).toHaveBeenLastCalledWith("studio", {
      kind: "configure_bot",
      botId: bot.id,
      name: "patch-check",
    });
    await expect(refresh).toHaveBeenCalledOnce();
  },
};
