import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";

import { TaskCardButton } from "./task-card";
import { taskCardClass } from "./task-card-class";
import { view } from "./story-fixtures";

const meta: Meta = { title: "Team/Task card" };
export default meta;
type Story = StoryObj;

const member = (id: string | null | undefined) => view.members.find((m) => m.id === id);

/** A board column: raised cards on the 16px radius, no outline and no shadow; the open one has the ink edge. */
export const Board: Story = {
  render: () => (
    <ul aria-label="Tasks" className="flex w-[300px] flex-col gap-ds-2 bg-surface p-ds-3">
      {view.tasks.map((task, index) => (
        <li key={task.id} className={taskCardClass({ list: false, open: index === 1 })}>
          <TaskCardButton
            task={task}
            list={false}
            member={member(task.assigneeId)}
            showStage
            childrenTasks={[]}
            onClick={() => undefined}
          />
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvasElement }) => {
    const [card] = within(canvasElement).getAllByRole("listitem");
    if (!card) throw new Error("No card");
    const style = getComputedStyle(card);
    await expect(style.borderTopLeftRadius).toBe("16px");
    await expect(style.borderTopWidth).toBe("0px");
    await expect(style.boxShadow).toBe("none");
    // The done stage is drawn in the success mark colour.
    await expect(
      canvasElement.querySelector('circle[fill="var(--ds-status-success-mark)"]'),
    ).not.toBeNull();
  },
};

/** The list: 36px rows with no line between them, grouped by space. */
export const List: Story = {
  render: () => (
    <ul aria-label="Tasks" className="w-[640px] space-y-px bg-surface p-ds-3">
      {view.tasks.map((task) => (
        <li key={task.id} className={taskCardClass({ list: true })}>
          <TaskCardButton
            task={task}
            list
            member={member(task.assigneeId)}
            showStage
            childrenTasks={[]}
            onClick={() => undefined}
          />
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvasElement }) => {
    for (const row of within(canvasElement).getAllByRole("button")) {
      await expect(row.getBoundingClientRect().height).toBe(36);
    }
    await expect(canvasElement.textContent).not.toContain("·");
  },
};
