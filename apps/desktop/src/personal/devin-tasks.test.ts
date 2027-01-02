import { expect, it } from "vitest";
import { devinSessions, type TeamView } from "@concors/api-client";
import { devinBlockedLine, devinDoneInView, devinSummary, devinTasks } from "./devin-tasks";
import { allValues, filterDevin, sectionsFor, taskChoices } from "./task-view";

const session = {
  id: "devin-a",
  botId: "bot-1",
  title: "Fix login",
  url: "https://app.devin.ai/sessions/a",
  stage: "Working",
  updatedAt: "2026-12-25T00:00:00.000Z",
} as const;

it("names the connected bot as owner and keeps a session whose bot is out of view", () => {
  const bots = [{ id: "bot-1", name: "reviewer", appearance: null }] as unknown as TeamView["bots"];
  const rows = devinTasks([session, { ...session, id: "devin-b", botId: "gone" }], bots);
  expect(rows.map((row) => row.owner?.name)).toEqual(["reviewer", undefined]);
  expect(devinTasks(null, bots)).toEqual([]);
});

it("adds a line only when Devin waits for the person", () => {
  expect(devinSummary({ stage: "Needs you" })).toBe("Waiting for you in Devin");
  for (const stage of ["Working", "Ready for review", "Done"] as const)
    expect(devinSummary({ stage })).toBe("");
});

it("rejects a stage the board has no column for and a link that is not a URL", () => {
  expect(devinSessions.safeParse({ sessions: [session] }).success).toBe(true);
  expect(devinSessions.safeParse({ sessions: [{ ...session, stage: "Blocked" }] }).success).toBe(
    false,
  );
  expect(devinSessions.safeParse({ sessions: [{ ...session, url: "sessions/a" }] }).success).toBe(
    false,
  );
});

it("keeps five finished rows in view across chats and Devin sessions", () => {
  expect(devinDoneInView(0, 8)).toBe(5);
  expect(devinDoneInView(1, 7)).toBe(4);
  expect(devinDoneInView(5, 3)).toBe(0);
  expect(devinDoneInView(7, 3)).toBe(0);
  expect(devinDoneInView(2, 1)).toBe(1);
});

it("says which key Devin refused, and nothing when none was", () => {
  const bots = [{ id: "bot-1", name: "reviewer", appearance: null }] as unknown as TeamView["bots"];
  expect(devinBlockedLine([], bots)).toBe("");
  expect(devinBlockedLine(["bot-1"], bots)).toContain("reviewer’s Devin key can’t list sessions");
  expect(devinBlockedLine(["bot-1"], bots)).toContain("ViewOrgSessions");
  expect(devinBlockedLine(["gone"], bots)).toMatch(/^A connected Devin key/);
});

it("reads a server that does not report refused keys", () => {
  expect(devinSessions.parse({ sessions: [] })).toEqual({ blocked: [], sessions: [] });
});

const filters = {
  Project: allValues,
  Repository: allValues,
  Machine: allValues,
  Agent: allValues,
  Status: allValues,
};

it("keeps Devin-only sections visible without putting finished reports in Needs you", () => {
  const sessions = devinTasks(
    [session, { ...session, id: "result", stage: "Ready for review" }],
    [],
  );
  const choices = taskChoices([], true);
  const groups = sectionsFor([], choices, filters, { group: "Status", empty: false }, sessions);
  expect(groups.map((g) => [g.title, g.sessions[0]?.id])).toEqual([["In progress", session.id]]);
  // A finished Devin session is done: it shows once the Status filter asks for Done.
  const done = { ...filters, Status: "Done" };
  expect(
    sectionsFor([], choices, done, { group: "Status", empty: false }, sessions).map((g) => [
      g.title,
      g.sessions[0]?.id,
    ]),
  ).toEqual([["Done", "result"]]);
  for (const group of ["None", "Agent", "Project", "Machine"] as const) {
    const sections = sectionsFor([], choices, filters, { group, empty: false }, sessions);
    expect(sections.flatMap((s) => s.sessions)).toEqual(sessions);
  }
});

it("filters Devin by agent and status and excludes it from machine-specific scopes", () => {
  const sessions = devinTasks([session], []);
  const order = { order: "Updated", reverse: false } as const;
  expect(
    filterDevin(sessions, { ...filters, Agent: "Devin", Status: "In progress" }, order),
  ).toEqual(sessions);
  for (const field of ["Project", "Repository", "Machine", "Status", "Agent"]) {
    expect(filterDevin(sessions, { ...filters, [field]: "other" }, order)).toEqual([]);
  }
});
