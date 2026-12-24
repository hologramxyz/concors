import type { WorkspacePullRequests } from "@concors/protocol";

/**
 * The one choice that narrows the Tasks page: a machine, a repository or a project. One is enough,
 * since a project is always on one machine; a repository is what several projects can share.
 */
export const ALL_TASKS = "all";

export interface FilterableTask {
  readonly machine: string;
  /** Unique across machines; also the stored value of a project filter. */
  readonly projectKey: string;
  readonly project: string;
  readonly repositories: readonly string[];
}
export interface FilterOption {
  readonly value: string;
  readonly kind: "machine" | "repository" | "project";
  readonly label: string;
  /** Tells apart two of the same name: a project's machine, a repository's owner. */
  readonly detail?: string | undefined;
  readonly machine?: string;
  readonly count: number;
}

export const machineFilter = (machine: string) => `machine:${machine}`;
export const repositoryFilter = (name: string) => `repository:${name.toLowerCase()}`;

/**
 * The repositories a chat works in: the one its folder is in, or, from the folder around several,
 * all of them.
 */
export function taskRepositories(
  directory: string,
  listing: WorkspacePullRequests | undefined,
): string[] {
  if (!listing) return [];
  const path = (value: string) => value.replaceAll("\\", "/").replace(/\/+$/, "");
  const from = path(directory);
  const inside = listing.repositories.filter(({ folders }) =>
    folders.some((folder) => {
      const root = path(listing.directory) + (folder && `/${folder}`);
      return from === root || from.startsWith(`${root}/`);
    }),
  );
  return (inside.length ? inside : listing.repositories).map(({ name }) => name);
}

export function matchesFilter(task: FilterableTask, filter: string): boolean {
  return (
    filter === ALL_TASKS ||
    filter === task.projectKey ||
    filter === machineFilter(task.machine) ||
    task.repositories.some((name) => filter === repositoryFilter(name))
  );
}

/** What there is to choose between. A section that would only repeat another is left out. */
export function filterOptions(
  tasks: readonly FilterableTask[],
  machineName: (machine: string) => string,
): FilterOption[] {
  const count = (value: string) => tasks.filter((task) => matchesFilter(task, value)).length;
  const byLabel = (a: FilterOption, b: FilterOption) =>
    a.label.localeCompare(b.label) || (a.detail ?? "").localeCompare(b.detail ?? "");

  const projects = [...new Map(tasks.map((task) => [task.projectKey, task])).values()];
  const machines = [...new Set(tasks.map((task) => task.machine))];
  const names = new Map(
    tasks.flatMap((task) => task.repositories.map((name) => [name.toLowerCase(), name] as const)),
  );
  const short = (name: string) => name.slice(name.indexOf("/") + 1);
  // One project to each repository and the other way round says nothing the projects do not.
  const own = [...names.keys()].every((name) => {
    const holding = tasks.filter((task) =>
      task.repositories.some((other) => other.toLowerCase() === name),
    );
    return (
      new Set(holding.map((task) => task.projectKey)).size === 1 &&
      holding.every((task) => task.repositories.length === 1)
    );
  });
  return [
    ...(machines.length > 1
      ? machines
          .map((machine): FilterOption => {
            const value = machineFilter(machine);
            return {
              value,
              kind: "machine",
              label: machineName(machine),
              machine,
              count: count(value),
            };
          })
          .sort(byLabel)
      : []),
    ...(own
      ? []
      : [...names.values()]
          .map((name): FilterOption => {
            const value = repositoryFilter(name);
            const repeats = [...names.values()].some(
              (other) => other !== name && short(other).toLowerCase() === short(name).toLowerCase(),
            );
            return {
              value,
              kind: "repository",
              label: short(name),
              detail: repeats ? name.slice(0, name.indexOf("/")) : undefined,
              count: count(value),
            };
          })
          .sort(byLabel)),
    ...projects
      .map((task): FilterOption => {
        const repeats = projects.some(
          (other) => other.project === task.project && other.projectKey !== task.projectKey,
        );
        return {
          value: task.projectKey,
          kind: "project",
          label: task.project,
          detail: repeats && machines.length > 1 ? machineName(task.machine) : undefined,
          count: count(task.projectKey),
        };
      })
      .sort(byLabel),
  ];
}
