import { useState } from "react";
import { ChevronDown, Folder } from "lucide-react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, waitFor } from "storybook/test";
import { Button } from "@/components/ui/button";
import { WorkspaceFilter } from "./workspace-filter";

const meta: Meta = { title: "Personal/Project filter", parameters: { layout: "padded" } };
export default meta;

const projects = [
  { machine: "agent-box", names: ["Cook", "Marketing", "Repos", "Research"] },
  { machine: "This computer", names: ["Concors", "Research"] },
].flatMap(({ machine, names }) =>
  names.map((name) => ({ id: machine + "/" + name, name, machine })),
);

function Comparison() {
  const [filter, setFilter] = useState("agent-box/Cook");
  return (
    <div className="mx-auto mt-ds-6 grid max-w-[460px] grid-cols-2 items-start gap-ds-6 text-fg-primary">
      <section className="grid w-48 max-w-full justify-items-start gap-ds-2">
        <h2 className="text-xs text-fg-secondary">Before</h2>
        <Button asChild variant="outline" size="lg" className="min-w-0 rounded-ds-sm">
          <div>
            <Folder />
            <span className="truncate">Cook</span>
            <span className="truncate text-fg-secondary">agent-box</span>
            <ChevronDown className="text-fg-secondary" />
          </div>
        </Button>
      </section>
      <section className="grid justify-items-start gap-ds-2">
        <h2 className="text-xs text-fg-secondary">Grouped by machine</h2>
        <WorkspaceFilter workspaces={projects} filter={filter} onFilter={setFilter} />
      </section>
    </div>
  );
}

export const Compare: StoryObj = {
  render: () => <Comparison />,
  play: async ({ canvas, userEvent }) => {
    const choose = async (name: string) => {
      await userEvent.click(canvas.getByRole("button", { name: /Projects shown/ }));
      await userEvent.click(await screen.findByRole("menuitemradio", { name }));
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    };
    await choose("Research This computer");
    await expect(canvas.getByText("This computer")).toBeVisible();
    await choose("All projects");
    await expect(canvas.getByText("All projects")).toBeVisible();
    await choose("Cook agent-box");
    await expect(canvas.getByRole("button")).toHaveAccessibleName("Projects shown: Cook");
  },
};
