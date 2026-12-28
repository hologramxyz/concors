import { useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { SquareKanban } from "lucide-react";
import { expect, fn, waitFor, within } from "storybook/test";

import { FilesProvider } from "@/files/provider";
import { ShortcutProvider } from "@/shortcuts/provider";
import { TeamHeader } from "@/team/parts";
import { WindowBandContext } from "@/window/band";
import { ProjectWorkspace } from "./project-workspace";

const meta = {
  title: "Workspace/No projects",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

/** The window's band over the content panel, as App.tsx lays them out. */
function Page({ name, children }: { name: string; children: ReactNode }) {
  const [band, setBand] = useState<HTMLElement | null>(null);
  return (
    <section aria-label={name} className="bg-canvas p-ds-2">
      <div ref={setBand} className="flex h-11 min-w-0 items-center" />
      <div className="h-[420px] rounded-lg bg-surface">
        <WindowBandContext value={band}>{children}</WindowBandContext>
      </div>
    </section>
  );
}

/** A machine with no projects: the band names the page as Tasks' does, at the same place. */
export const NoProjects: Story = {
  render: () => (
    <ShortcutProvider>
      <Page name="Projects page">
        <FilesProvider beforeLeaveRef={{ current: null }}>
          <ProjectWorkspace
            workspace={{
              schemaVersion: 1,
              machineId: "machine",
              epoch: "epoch",
              revision: 1,
              projects: [],
              selection: null,
            }}
            connected
            canEdit
            onCommand={fn()}
            execute={fn(async () => undefined)}
            onAddProject={fn()}
            onOpenFolder={fn()}
          />
        </FilesProvider>
      </Page>
      <Page name="Tasks page">
        <TeamHeader
          icon={<SquareKanban className="size-ds-icon-sm shrink-0 text-fg-secondary" />}
          title="Tasks"
        />
      </Page>
    </ShortcutProvider>
  ),
  play: async ({ canvas }) => {
    const place = async (name: string) => {
      const page = canvas.getByRole("region", { name: `${name} page` });
      const title = await waitFor(() => within(page).getByRole("heading", { name }));
      const icon = title.previousElementSibling;
      if (!icon) throw new Error("The icon");
      const from = page.getBoundingClientRect();
      const at = (element: Element) => {
        const box = element.getBoundingClientRect();
        return [box.left - from.left, box.top - from.top, box.height];
      };
      return { title: at(title), icon: at(icon), font: getComputedStyle(title).font };
    };
    await expect(await place("Projects")).toEqual(await place("Tasks"));
    await expect(
      canvas.getByRole("heading", { name: "Start working on this machine" }),
    ).toBeVisible();
  },
};
