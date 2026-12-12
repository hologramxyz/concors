import type { TeamView } from "@concors/api-client";
export type Task = TeamView["tasks"][number];
export const priorities = ["urgent", "high", "medium", "low", "none"] as const;
export type Priority = (typeof priorities)[number];
export const priorityName = {
  urgent: "Urgent",
  high: "High",
  medium: "Medium",
  low: "Low",
  none: "No priority",
};
export const taskKey = (task: Task) => (task.number ? "CON-" + task.number : "Task");

export type TaskDraft = Partial<
  Pick<
    Task,
    | "title"
    | "description"
    | "stage"
    | "priority"
    | "labels"
    | "estimate"
    | "assigneeId"
    | "parentId"
    | "dueDate"
  >
>;
