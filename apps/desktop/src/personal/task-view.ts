import { agentProviderName } from "@concors/protocol";
import { filterOptions, matchesFilter, type FilterableTask } from "./task-filter";
import type { DevinTask } from "./devin-tasks";
import { readPref, usePref } from "./task-prefs";
import { groupForStage, taskGroups, type PersonalTask } from "./work";

export const fields = ["Project", "Repository", "Status", "Agent", "Machine"] as const;
export type Field = (typeof fields)[number];
export type Filters = Record<Field, string>;
export interface Option {
  id: string;
  name: string;
  machine?: string | undefined;
  owner?: string | undefined;
}
export type Choices = Record<Field, Option[]>;
export const allValues = "all";

type Row = PersonalTask & FilterableTask & { machineName: string };
type SingleField = Exclude<Field, "Repository">;

function value(row: Row, field: SingleField) {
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

export function taskChoices(rows: Row[], connected: readonly DevinTask["agent"][] = []): Choices {
  const options = (field: SingleField) => {
    const unique = new Map<string, Option>();
    for (const row of rows) {
      const id = value(row, field);
      if (unique.has(id)) continue;
      const name = field === "Project" ? row.project : field === "Machine" ? row.machineName : id;
      unique.set(id, { id, name, machine: field === "Project" ? row.machineName : undefined });
    }
    if (field === "Agent")
      for (const agent of connected)
        if (!unique.has(agent)) unique.set(agent, { id: agent, name: agent });
    return [...unique.values()].sort(
      (a, b) => a.name.localeCompare(b.name) || (a.machine ?? "").localeCompare(b.machine ?? ""),
    );
  };
  const machines = options("Machine");
  const labels = new Map(machines.map(({ id, name }) => [id, name]));
  const repositories = filterOptions(rows, (id) => labels.get(id) ?? id)
    .filter((option) => option.kind === "repository")
    .map(({ value, label, detail }) => ({ id: value, name: label, owner: detail }));
  return {
    Project: options("Project"),
    Repository: repositories,
    Status: taskGroups.map((name) => ({ name, id: name })),
    Agent: options("Agent"),
    Machine: machines,
  };
}

export function matchesTask(row: Row, filters: Filters) {
  return fields.every(
    (field) =>
      filters[field] === allValues ||
      (field === "Repository"
        ? matchesFilter(row, filters[field])
        : filters[field] === value(row, field)),
  );
}

export function useTaskFilters(choices: Choices, user: string) {
  // Main stored the three scope choices under one key. Keep that selection until changed.
  const saved = readPref("concors.tasks.project." + user);
  function useField(field: Field) {
    const fallback =
      field === "Machine" && saved?.startsWith("machine:")
        ? saved.slice("machine:".length)
        : field === "Repository" && saved?.startsWith("repository:")
          ? saved
          : allValues;
    return usePref(
      "concors.tasks." + field.toLowerCase() + "." + user,
      [allValues, ...choices[field].map((option) => option.id)],
      choices[field].some(({ id }) => id === fallback) ? fallback : allValues,
    );
  }
  const [Project, project] = useField("Project");
  const [Repository, repository] = useField("Repository");
  const [Agent, agent] = useField("Agent");
  const [Status, status] = useField("Status");
  const [Machine, machine] = useField("Machine");
  const filters = { Project, Repository, Agent, Status, Machine };
  const setters = {
    Project: project,
    Repository: repository,
    Agent: agent,
    Status: status,
    Machine: machine,
  };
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

// A finished external session has no decision to act on in Concors.
function devinGroup(task: DevinTask) {
  return task.stage === "Ready for review" ? "Done" : groupForStage[task.stage];
}

export function filterDevin(
  sessions: DevinTask[],
  filters: Filters,
  display: Pick<ReturnType<typeof useTaskDisplay>, "order" | "reverse">,
) {
  // Organization sessions have no local machine, repository or project.
  if (
    filters.Project !== allValues ||
    filters.Repository !== allValues ||
    filters.Machine !== allValues
  )
    return [];
  const rows = sessions.filter(
    (s) =>
      (filters.Agent === allValues || filters.Agent === s.agent) &&
      (filters.Status === allValues ? devinGroup(s) !== "Done" : filters.Status === devinGroup(s)),
  );
  if (display.order === "Title") rows.sort((a, b) => a.title.localeCompare(b.title));
  if (display.reverse) rows.reverse();
  return rows;
}

export function sectionsFor<T extends Row>(
  rows: T[],
  choices: Choices,
  filters: Filters,
  { group, empty }: Pick<ReturnType<typeof useTaskDisplay>, "group" | "empty">,
  devin: DevinTask[] = [],
) {
  if (group === "None") return [{ key: "none", title: "All tasks", tasks: rows, sessions: devin }];
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const key = value(row, group);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  const options = [...choices[group]];
  // Connected bots' work has no machine or project, so each service gets a group of its own.
  if (group === "Machine" || group === "Project")
    for (const agent of new Set(devin.map((task) => task.agent)))
      options.push({ id: "external/" + agent, name: agent });
  return options.flatMap((option) => {
    if (filters[group] !== allValues && filters[group] !== option.id) return [];
    // Done is not a group of the page: it shows only when the Status filter asks for it.
    if (group === "Status" && option.id === "Done" && filters.Status !== "Done") return [];
    const tasks = buckets.get(option.id) ?? [];
    const sessions = devin.filter(
      (session) =>
        option.id ===
        (group === "Status"
          ? devinGroup(session)
          : group === "Agent"
            ? session.agent
            : "external/" + session.agent),
    );
    if (!tasks.length && !sessions.length && !empty) return [];
    const duplicate =
      option.machine &&
      choices[group].some((other) => other.id !== option.id && other.name === option.name);
    return [
      {
        key: group + "/" + option.id,
        title: duplicate ? option.name + " (" + option.machine + ")" : option.name,
        tasks,
        sessions,
      },
    ];
  });
}
