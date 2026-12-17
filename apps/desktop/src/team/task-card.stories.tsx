import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";

import { TaskCardButton } from "./task-card";
import { taskCardClass } from "./task-card-class";
import { view } from "./story-fixtures";

const meta: Meta = { title: "Team/Task card" };
export default meta;
type Story = StoryObj;

const member = (id: string | null | undefined) => view.members.find((m) => m.id === id);

/** A board column: raised cards on the 12px radius, no outline and no shadow; the open one has the ink edge. */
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
    await expect(style.borderTopLeftRadius).toBe("12px");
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

const base = view.tasks[0];

/**
 * Every state a card shows: each stage and each priority, a bare card (title only), every detail
 * (labels, due date, estimate, comments, assignee), a long title, and the open card.
 */
export const States: Story = {
  render: () => {
    if (!base) return <></>;
    const stages = ["backlog", "todo", "working", "review", "done"] as const;
    const priorities = ["none", "low", "medium", "high", "urgent"] as const;
    const cards = [
      ...stages.map((stage, index) => ({
        ...base,
        id: `stage-${stage}`,
        number: 100 + index,
        title: `A task in ${stage}`,
        stage,
        priority: priorities[index] ?? "none",
        labels: [],
        dueDate: null,
        commentCount: 0,
        estimate: null,
        assigneeId: null,
      })),
      {
        ...base,
        id: "bare",
        number: 110,
        title: "Just a title",
        labels: [],
        dueDate: null,
        commentCount: 0,
        estimate: null,
        assigneeId: null,
      },
      { ...base, id: "full", number: 111 },
      {
        ...base,
        id: "long",
        number: 112,
        title:
          "Audit every empty state across the app, the phone layout included, and write down what each one should say",
      },
    ];
    return (
      <ul aria-label="Tasks" className="flex w-[300px] flex-col gap-ds-2 bg-surface p-ds-3">
        {cards.map((task) => (
          <li
            key={task.id}
            data-card={task.id}
            className={taskCardClass({ list: false, open: task.id === "full" })}
          >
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
    );
  },
  play: async ({ canvasElement }) => {
    for (const stage of ["backlog", "todo", "working", "review", "done"])
      await expect(canvasElement.querySelector(`[data-stage-icon="${stage}"]`)).not.toBeNull();
    for (const priority of ["low", "medium", "high", "urgent"])
      await expect(
        canvasElement.querySelector(`[data-priority-icon="${priority}"]`),
      ).not.toBeNull();
    // Every card keeps the same 12px radius and no outline, open or not.
    for (const card of canvasElement.querySelectorAll<HTMLElement>("[data-card]"))
      await expect(getComputedStyle(card).borderTopLeftRadius).toBe("12px");
    await expect(canvasElement.textContent).not.toContain("·");
  },
};
