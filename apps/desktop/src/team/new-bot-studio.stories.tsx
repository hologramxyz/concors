import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, within } from "storybook/test";
import { NewBotDialog } from "./avatars";

const meta: Meta = { title: "Team/New bot studio", parameters: { layout: "fullscreen" } };
export default meta;

const appearance = fn();
const submit = fn();

function Example({ external = false }) {
  return (
    <NewBotDialog
      title="New bot"
      description="Choose an avatar and a template."
      taken={["Reviewer"]}
      external={external}
      setup={null}
      error=""
      busy={false}
      canCreate
      onAppearance={appearance}
      onSubmit={(event) => {
        event.preventDefault();
        submit(Object.fromEntries(new FormData(event.currentTarget)));
      }}
      onClose={fn()}
    />
  );
}

export const Ready: StoryObj = {
  render: () => <Example />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "New bot" }, { timeout: 8000 }),
    );
    const create = dialog.getByRole("button", { name: "Create bot" });
    await expect(create).toBeDisabled();
    await expect(dialog.queryByRole("textbox")).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Reviewer" }));
    await expect(create).toBeDisabled();
    await userEvent.click(dialog.getByRole("button", { name: "Dome" }));
    await expect(appearance).toHaveBeenLastCalledWith(expect.objectContaining({ body: "dome" }));
    await userEvent.click(create);
    await expect(submit).toHaveBeenLastCalledWith({ name: "reviewer-2", template: "Reviewer" });
  },
};

export const External: StoryObj = {
  render: () => <Example external />,
  play: async ({ userEvent }) => {
    const dialog = within(
      await screen.findByRole("dialog", { name: "New bot" }, { timeout: 8000 }),
    );
    const connect = dialog.getByRole("button", { name: "Connect bot" });
    await userEvent.click(dialog.getByRole("button", { name: "Use this avatar" }));
    await expect(connect).toBeDisabled();
    await userEvent.click(dialog.getByRole("radio", { name: "Face" }));
    await userEvent.click(dialog.getByRole("button", { name: "Goofy" }));
    await userEvent.click(dialog.getByRole("button", { name: "Violet" }));
    await userEvent.click(dialog.getByRole("radio", { name: "Material" }));
    await userEvent.click(dialog.getByRole("button", { name: "Glass" }));
    await userEvent.click(dialog.getByRole("radio", { name: "Shape" }));
    await userEvent.click(dialog.getByRole("button", { name: "Bear" }));
    await expect(appearance).toHaveBeenLastCalledWith(
      expect.objectContaining({
        body: "bear",
        face: "face-goofy",
        palette: "violet",
        material: "glass",
      }),
    );
    await userEvent.click(dialog.getByRole("button", { name: "Custom" }));
    await userEvent.click(connect);
    await expect(submit).toHaveBeenLastCalledWith({ name: "bot", template: "Custom" });
  },
};
