import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, waitFor } from "storybook/test";
import { filterOptions } from "./task-filter";
import { TaskFilterMenu } from "./task-filter-menu";

const meta: Meta = { title: "Personal/Task filter", parameters: { layout: "padded" } };
export default meta;

const tasks = [
  ["local", "concors", "concors"],
  ["local", "concors", "concors"],
  ["evan-agent", "concors", "concors"],
  ["evan-agent", "studio", "concors"],
  ["evan-agent", "Hologram", "holo-server"],
].map(([machine = "", project = "", repository]) => ({
  machine,
  project,
  projectKey: `${machine}/${project}`,
  repositories: [`hologramxyz/${repository}`],
}));
const options = filterOptions(tasks, (id) => (id === "local" ? "This computer" : id));

function Demo() {
  const [filter, setFilter] = useState("all");
  return (
    <div className="flex h-[520px] justify-center">
      <div>
        <TaskFilterMenu options={options} filter={filter} onFilter={setFilter} />
      </div>
    </div>
  );
}

export const Choose: StoryObj = {
  render: () => <Demo />,
  play: async ({ canvas, userEvent }) => {
    const trigger = () => canvas.getByRole("button", { name: /^Tasks shown/ });
    const choose = async (name: RegExp) => {
      await userEvent.click(trigger());
      await userEvent.click(await screen.findByRole("option", { name }));
      await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
    };
    await choose(/^evan-agent/);
    await expect(trigger()).toHaveAccessibleName("Tasks shown: evan-agent");
    await choose(/^holo-server/);
    await expect(trigger()).toHaveAccessibleName("Tasks shown: holo-server");
    // Two projects of one name are told apart by their machine, in the menu and once chosen.
    await choose(/^concors\s*This computer/);
    await expect(trigger()).toHaveAccessibleName("Tasks shown: concors This computer");

    // Typing finds by the words on screen, never by the IDs behind them.
    await userEvent.click(trigger());
    const find = await screen.findByRole("combobox");
    await userEvent.type(find, "repository:");
    await expect(await screen.findByText("No matches")).toBeVisible();
    await userEvent.clear(find);
    await userEvent.type(find, "stu");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    await userEvent.keyboard("{Enter}");
    await expect(trigger()).toHaveAccessibleName("Tasks shown: studio");
    await userEvent.click(trigger());
    await expect(await screen.findByRole("option", { name: /^studio/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  },
};
