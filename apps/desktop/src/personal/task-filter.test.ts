import { expect, it } from "vitest";
import type { WorkspacePullRequests } from "@concors/protocol";
import {
  ALL_TASKS,
  filterOptions,
  machineFilter,
  matchesFilter,
  repositoryFilter,
  taskRepositories,
  type FilterableTask,
} from "./task-filter";

const task = (machine: string, project: string, repositories: string[] = []): FilterableTask => ({
  machine,
  project,
  projectKey: `${machine}/${project}`,
  repositories,
});
const label = (machine: string) => (machine === "local" ? "This computer" : machine);
const app = "hologramxyz/concors";
const server = "hologramxyz/holo-server";

it("offers machines, repositories and projects with what each would show", () => {
  const tasks = [
    task("local", "concors", [app]),
    task("local", "concors", [app]),
    task("evan-agent", "concors", [app]),
    task("evan-agent", "studio", [app]),
    task("evan-agent", "Hologram", [server]),
    task("evan-agent", "Hologram", [app, server]),
  ];
  const options = filterOptions(tasks, label);
  expect(options.map((o) => [o.kind, o.label, o.detail, o.count])).toEqual([
    ["machine", "evan-agent", undefined, 4],
    ["machine", "This computer", undefined, 2],
    ["repository", "concors", undefined, 5],
    ["repository", "holo-server", undefined, 2],
    ["project", "concors", "evan-agent", 1],
    ["project", "concors", "This computer", 2],
    ["project", "Hologram", undefined, 2],
    ["project", "studio", undefined, 1],
  ]);
  // Every count is what the choice then lists.
  for (const { value, count } of options)
    expect(tasks.filter((item) => matchesFilter(item, value))).toHaveLength(count);
  expect(tasks.every((item) => matchesFilter(item, ALL_TASKS))).toBe(true);
});

it("leaves out sections that would only repeat the projects", () => {
  const kinds = (tasks: FilterableTask[]) => [
    ...new Set(filterOptions(tasks, label).map((option) => option.kind)),
  ];
  expect(kinds([task("local", "a"), task("local", "b")])).toEqual(["project"]);
  expect(kinds([task("local", "a", ["x/a"]), task("local", "b", ["x/b"])])).toEqual(["project"]);
  expect(kinds([task("local", "a", ["x/a"]), task("local", "b", ["x/a"])])).toEqual([
    "repository",
    "project",
  ]);
  expect(kinds([task("local", "a", ["x/a", "x/b"])])).toEqual(["repository", "project"]);
  expect(kinds([task("local", "a"), task("cloud", "b")])).toEqual(["machine", "project"]);
  expect(filterOptions([], label)).toEqual([]);
});

it("treats a repository as one whatever its letters' case, and names owners only to tell apart", () => {
  const tasks = [
    task("local", "a", ["Hologram/App"]),
    task("local", "b", ["hologram/app"]),
    task("local", "c", ["other/app", "hologram/site"]),
  ];
  const repositories = filterOptions(tasks, label).filter((o) => o.kind === "repository");
  expect(repositories.map((o) => [o.label.toLowerCase(), o.detail, o.count])).toEqual([
    ["app", "hologram", 2],
    ["app", "other", 1],
    ["site", undefined, 1],
  ]);
  expect(matchesFilter(tasks[0]!, repositoryFilter("HOLOGRAM/app"))).toBe(true);
});

it("never takes a machine, repository or project for another kind of the same name", () => {
  const named = { ...task("concors", "concors", ["x/concors"]), projectKey: "concors" };
  const other = { ...task("m", "p", ["x/concors"]), projectKey: "p" };
  expect(matchesFilter(other, "concors")).toBe(false);
  expect(matchesFilter(other, machineFilter("concors"))).toBe(false);
  expect(matchesFilter(named, "concors")).toBe(true);
  expect(matchesFilter(other, repositoryFilter("x/concors"))).toBe(true);
});

it("finds a chat's repository from its folder", () => {
  const listing = (
    directory: string,
    repositories: { name: string; folders: string[] }[],
  ): WorkspacePullRequests => ({
    projectId: crypto.randomUUID(),
    directory,
    repositories: repositories.map((item) => ({
      ...item,
      url: `https://github.com/${item.name}`,
      openCount: 0,
      pullRequests: [],
      error: null,
    })),
  });
  const folder = listing("/home/dev/hologram", [
    { name: app, folders: ["concors", "concors-two"] },
    { name: server, folders: ["holo-server"] },
  ]);
  expect(taskRepositories("/home/dev/hologram/concors/apps", folder)).toEqual([app]);
  expect(taskRepositories("/home/dev/hologram/concors-two", folder)).toEqual([app]);
  expect(taskRepositories("/home/dev/hologram/holo-server/", folder)).toEqual([server]);
  // From the folder around them, or a worktree elsewhere, it could be any.
  expect(taskRepositories("/home/dev/hologram", folder)).toEqual([app, server]);
  expect(taskRepositories("/home/dev/concors-wt", folder)).toEqual([app, server]);
  const windows = listing("C:\\dev\\hologram", [{ name: app, folders: ["concors"] }]);
  expect(taskRepositories("C:\\dev\\hologram\\concors\\src", windows)).toEqual([app]);
  expect(taskRepositories("/anywhere", undefined)).toEqual([]);
});
