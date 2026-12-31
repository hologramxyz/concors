import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, waitFor } from "storybook/test";
import { ActiveFilters, TaskFilter } from "./task-filters";
import { TaskDisplay } from "./task-display";
import { useTaskFilters, useTaskDisplay } from "./task-view";
import { taskGroups } from "./work";

const meta: Meta = { title: "Personal/Task controls", parameters: { layout: "padded" } };
export default meta;
const option = (name: string) => ({ id: name, name });
const machines = ["agent-box", "This computer"];
function Toolbar() {
  const filters = useTaskFilters(
    {
      Project: machines.flatMap((machine) =>
        ["Cook", "Research"].map((name) => ({ name, id: machine + "/" + name, machine })),
      ),
      Repository: [option("concors"), option("concors-server")],
      Status: taskGroups.map(option),
      Machine: machines.map(option),
      Agent: ["Codex", "Claude Code"].map(option),
    },
    "story",
  );
  const display = useTaskDisplay();
  return (
    <div className="flex items-center gap-ds-2 text-fg-primary">
      <span className="ds-page-title">Tasks</span>
      <ActiveFilters {...filters} />
      <span className="flex-1" />
      <TaskFilter {...filters} />
      <TaskDisplay display={display} hidden={[]} restore={() => undefined} />
    </div>
  );
}
export const Controls: StoryObj = {
  render: () => <Toolbar />,
  play: async ({ canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: "Filter tasks" });
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("option", { name: /^Project/ }));
    await userEvent.click(await screen.findByRole("option", { name: "Research This computer" }));
    await expect(await canvas.findByText("This computer")).toBeVisible();
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("option", { name: /^Repository/ }));
    await userEvent.click(await screen.findByRole("option", { name: "concors-server" }));
    await expect(await canvas.findByText("+1")).toBeVisible();
    await userEvent.click(trigger);
    await waitFor(() =>
      expect(screen.getByRole("option", { name: /Repository.*concors-server/ })).toBeVisible(),
    );
    await userEvent.click(await screen.findByRole("button", { name: "Clear filters" }));
    await expect(canvas.queryByText("This computer")).toBeNull();
  },
};
