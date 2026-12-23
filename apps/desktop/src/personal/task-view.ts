import { agentProviderName } from "@concors/protocol";
import { usePref } from "./task-prefs";
import { groupForStage, taskGroups, type PersonalTask } from "./work";

export const fields = ["Project", "Status", "Agent", "Machine"] as const;
export type Field = (typeof fields)[number];
export type Filters = Record<Field, string>;
export interface Option {
  id: string;
  name: string;
  machine?: string | undefined;
}
export type Choices = Record<Field, Option[]>;
export const allValues = "all";

type Row = PersonalTask & { machine: string; projectKey: string; machineName: string };

function value(row: Row, field: Field) {
  switch (field) {
    case "Status":
      return groupForStage[row.stage];
    case "Project":
      return row.projectKey;
    case "Machine":
      return row.machine;
    case "Agent":
      return row.agent.providerLabel ?? agentProviderName(row.agent.provider);
  }
}

export function taskChoices(rows: Row[]): Choices {
  const options = (field: Field) => {
    const unique = new Map<string, Option>();
    for (const row of rows) {
      const id = value(row, field);
      if (unique.has(id)) continue;
      const name = field === "Project" ? row.project : field === "Machine" ? row.machineName : id;
      unique.set(id, { id, name, machine: field === "Project" ? row.machineName : undefined });
    }
    return [...unique.values()].sort(
      (a, b) => a.name.localeCompare(b.name) || (a.machine ?? "").localeCompare(b.machine ?? ""),
    );
  };
  return {
    Project: options("Project"),
    Status: taskGroups.map((name) => ({ name, id: name })),
    Agent: options("Agent"),
    Machine: options("Machine"),
  };
}

export function matchesTask(row: Row, filters: Filters) {
  return fields.every(
    (field) => filters[field] === allValues || filters[field] === value(row, field),
  );
}

export function useTaskFilters(choices: Choices, user: string) {
  function useField(field: Field) {
    return usePref(
      "concors.tasks." + field.toLowerCase() + "." + user,
      [allValues, ...choices[field].map((option) => option.id)],
      allValues,
    );
  }
  const [Project, project] = useField("Project");
  const [Agent, agent] = useField("Agent");
  const [Status, status] = useField("Status");
  const [Machine, machine] = useField("Machine");
  const filters = { Project, Agent, Status, Machine };
  const setters = { Project: project, Agent: agent, Status: status, Machine: machine };
  const change = (field: Field, id: string) => setters[field](id);
  const clear = () => fields.forEach((field) => change(field, allValues));
  return { filters, choices, change, clear };
}

export const groupings = ["Status", "Project", "Agent", "Machine", "None"] as const;
export const orderings = ["Updated", "Title"] as const;
export const properties = ["Agent", "Project", "Machine", "Age", "Summary"] as const;
export type Property = (typeof properties)[number];
export type Properties = Record<Property, boolean>;

function useToggle(name: string, initial = true) {
  const [stored, set] = usePref(
    "concors.tasks." + name,
    ["on", "off"] as const,
    initial ? "on" : "off",
  );
  return [stored === "on", (next: boolean) => set(next ? "on" : "off")] as const;
}

export function useTaskDisplay(multipleMachines = false) {
  const [view, setView] = usePref("concors.tasks.view", ["board", "list"] as const, "list");
  const [group, setGroup] = usePref("concors.tasks.group", groupings, "Status");
  const [order, setOrder] = usePref("concors.tasks.order", orderings, "Updated");
  const [reverse, setReverse] = useToggle("reverse", false);
  const [empty, setEmpty] = useToggle("empty");
  const [Agent, agent] = useToggle("showAgent");
  const [Project, project] = useToggle("showProject");
  const [Machine, machine] = useToggle("showMachine", multipleMachines || view === "board");
  const [Age, age] = useToggle("showAge");
  const [Summary, summary] = useToggle("showSummary");
  const shown = { Agent, Project, Machine, Age, Summary };
  const toggle = (key: Property) =>
    ({ Agent: agent, Project: project, Machine: machine, Age: age, Summary: summary })[key](
      !shown[key],
    );
  return {
    view,
    setView,
    group,
    setGroup,
    order,
    setOrder,
    reverse,
    setReverse,
    empty,
    setEmpty,
    shown,
    toggle,
  };
}

export function sectionsFor<T extends Row>(
  rows: T[],
  choices: Choices,
  filters: Filters,
  { group, empty }: Pick<ReturnType<typeof useTaskDisplay>, "group" | "empty">,
) {
  if (group === "None") return [{ key: "none", title: "All tasks", tasks: rows }];
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const key = value(row, group);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  return choices[group].flatMap((option) => {
    if (filters[group] !== allValues && filters[group] !== option.id) return [];
    const tasks = buckets.get(option.id) ?? [];
    if (!tasks.length && !empty) return [];
    const duplicate =
      option.machine &&
      choices[group].some((other) => other.id !== option.id && other.name === option.name);
    return [
      {
        key: group + "/" + option.id,
        title: duplicate ? option.name + " (" + option.machine + ")" : option.name,
        tasks,
      },
    ];
  });
}
