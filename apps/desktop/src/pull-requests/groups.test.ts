import { expect, it } from "vitest";
import type { PullRequest, PullRequestRepository } from "@concors/protocol";
import { groupByRepository, holderNames, shownPullRequests } from "./groups";

const pullRequest = (number: number): PullRequest => ({
  number,
  title: `Change ${number}`,
  url: `https://github.com/hologram/app/pull/${number}`,
  author: null,
  mine: false,
  draft: false,
  branch: `change-${number}`,
  createdAt: "",
  updatedAt: "",
  review: null,
  checks: null,
});
const repository = (
  name: string,
  numbers: number[],
  more: Partial<PullRequestRepository> = {},
): PullRequestRepository => ({
  name,
  url: `https://github.com/${name}`,
  folders: [""],
  openCount: numbers.length,
  pullRequests: numbers.map(pullRequest),
  error: null,
  permission: "write",
  ...more,
});
const project = (key: string, repositories: PullRequestRepository[], live = true) => ({
  key,
  live,
  listing: { projectId: crypto.randomUUID(), directory: `/${key}`, repositories },
});
const numbers = (rows: readonly { pullRequest: PullRequest }[]) =>
  rows.map((row) => row.pullRequest.number);

it("lists a repository once however many projects share it, and each pull request once", () => {
  const all = [5, 4, 3, 2, 1];
  const groups = groupByRepository([
    project("local", [repository("hologram/app", all, { held: [2] })]),
    project("hologram", [
      repository("Hologram/App", all, { held: [] }),
      repository("hologram/site", [7], { held: [7] }),
    ]),
    project("studio", [repository("hologram/app", all, { held: [4] })]),
  ]);
  expect(groups.map((group) => group.repository.name)).toEqual(["hologram/app", "hologram/site"]);
  const app = groups[0]!;
  expect(numbers(app.held)).toEqual([4, 2]);
  expect(app.held.map((row) => row.holders.map((holder) => holder.key))).toEqual([
    ["studio"],
    ["local"],
  ]);
  expect(numbers(app.others)).toEqual([5, 3, 1]);
  expect(app.others.every((row) => !row.holders.length)).toBe(true);
});

it("names every project holding a branch, and acts through one that can", () => {
  const [group] = groupByRepository([
    project("offline", [repository("a/b", [1, 2], { held: [1] })], false),
    project("reader", [repository("a/b", [1, 2], { held: [1], permission: "read" })]),
    project("writer", [repository("a/b", [1, 2], { held: [] })]),
  ]);
  expect(group?.held[0]?.holders.map((holder) => holder.key)).toEqual(["offline", "reader"]);
  expect(group?.held[0]?.via.key).toBe("reader");
  expect(group?.held[0]?.repository.permission).toBe("read");
  expect(group?.others[0]?.via.key).toBe("writer");
});

it("shows a listing that loaded over one that failed", () => {
  const [group] = groupByRepository([
    project("signed-out", [repository("a/b", [], { error: "Cannot see it.", permission: null })]),
    project("works", [repository("a/b", [1], { permission: "read" })], false),
  ]);
  expect(group?.repository.error).toBeNull();
  expect(numbers(group?.others ?? [])).toEqual([1]);
});

it("puts repositories with held pull requests first, then the busiest", () => {
  const groups = groupByRepository([
    project("one", [
      repository("a/quiet", []),
      repository("a/busy", [1, 2, 3], { held: [] }),
      repository("a/mine", [1], { held: [1] }),
    ]),
  ]);
  expect(groups.map((group) => group.repository.name)).toEqual(["a/mine", "a/busy", "a/quiet"]);
});

it("folds what no project holds, or all but the latest five when none is held", () => {
  const seven = [7, 6, 5, 4, 3, 2, 1];
  const split = (held?: number[]) => {
    const [group] = groupByRepository([
      project("one", [repository("a/b", seven, held ? { held } : {})]),
    ]);
    const { shown, more } = shownPullRequests(group!);
    return [numbers(shown), numbers(more)];
  };
  expect(split([6])).toEqual([[6], [7, 5, 4, 3, 2, 1]]);
  expect(split([])).toEqual([
    [7, 6, 5, 4, 3],
    [2, 1],
  ]);
  // An older daemon says nothing about holding.
  expect(split()).toEqual(split([]));
});

it("adds the machine to a project's name only where two machines have one of that name", () => {
  const named = (name: string, machine?: string) => ({ project: { name }, machine });
  const local = named("concors", "This computer");
  const cloud = named("concors", "evan-agent");
  const studio = named("studio", "evan-agent");
  expect(holderNames([local, cloud, studio], [local, cloud, studio])).toEqual([
    "concors This computer",
    "concors evan-agent",
    "studio",
  ]);
  expect(holderNames([local], [local, studio])).toEqual(["concors"]);
});
