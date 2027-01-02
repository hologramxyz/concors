import { expect, it } from "vitest";
import {
  botTasks as botTaskList,
  devinSessions,
  grokTasks as grokTaskList,
  type TeamView,
} from "@concors/api-client";
import {
  connectedTasks,
  devinBlockedLine,
  devinDoneInView,
  devinSummary,
  devinTasks,
  grokTasks,
} from "./devin-tasks";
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
  const choices = taskChoices([], ["Devin"]);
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

const asked = {
  id: "message-a",
  botId: "bot-2",
  roomId: "room-a",
  title: "Draft the launch post",
  stage: "Working",
  updatedAt: "2026-12-26T00:00:00.000Z",
} as const;

it("lists Grok tasks under their own agent, latest first beside Devin's", () => {
  const bots = [{ id: "bot-2", name: "writer", appearance: null }] as unknown as TeamView["bots"];
  const devin = devinTasks([session], bots);
  const grok = grokTasks([asked, { ...asked, id: "message-b", stage: "Done" }], bots);
  expect(grok.map((row) => [row.agent, row.owner?.name])).toEqual([
    ["Grok Bot", "writer"],
    ["Grok Bot", "writer"],
  ]);
  const rows = connectedTasks(devin, grok);
  expect(rows.map((row) => row.id)).toEqual(["message-a", "message-b", session.id]);
  expect(connectedTasks(devin, [])).toBe(devin);
  const choices = taskChoices([], ["Devin", "Grok Bot"]);
  expect(choices.Agent.map((option) => option.name)).toEqual(["Devin", "Grok Bot"]);
  const order = { order: "Updated", reverse: false } as const;
  // Done tasks show only when the Status filter asks for them.
  expect(filterDevin(rows, { ...filters, Agent: "Grok Bot" }, order)).toEqual([grok[0]]);
  expect(filterDevin(rows, { ...filters, Agent: "Grok Bot", Status: "Done" }, order)).toEqual([
    grok[1],
  ]);
  expect(filterDevin(rows, { ...filters, Agent: "Devin" }, order)).toEqual(devin);
  const byAgent = sectionsFor([], choices, filters, { group: "Agent", empty: false }, rows);
  expect(byAgent.map((g) => [g.title, g.sessions.length])).toEqual([
    ["Devin", 1],
    ["Grok Bot", 2],
  ]);
  const byStatus = sectionsFor([], choices, filters, { group: "Status", empty: false }, rows);
  expect(byStatus.map((g) => [g.title, g.sessions.map((s) => s.id)])).toEqual([
    ["In progress", ["message-a", session.id]],
  ]);
  const done = { ...filters, Status: "Done" };
  const byDone = sectionsFor([], choices, done, { group: "Status", empty: false }, rows);
  expect(byDone.map((g) => [g.title, g.sessions.map((s) => s.id)])).toEqual([
    ["Done", ["message-b"]],
  ]);
  const byMachine = sectionsFor([], choices, filters, { group: "Machine", empty: false }, rows);
  expect(byMachine.map((g) => g.title)).toEqual(["Grok Bot", "Devin"]);
});

it("rejects a Grok stage other than waiting or answered", () => {
  expect(grokTaskList.safeParse({ tasks: [asked] }).success).toBe(true);
  expect(grokTaskList.safeParse({ tasks: [{ ...asked, stage: "Needs you" }] }).success).toBe(false);
});

it("lists a prompt-connected Devin's work under Devin, opening its chat", () => {
  const bots = [{ id: "bot-3", name: "helper", appearance: null }] as unknown as TeamView["bots"];
  const sent = { ...asked, id: "message-c", botId: "bot-3", provider: "devin" } as const;
  expect(botTaskList.safeParse({ tasks: [sent] }).success).toBe(true);
  expect(botTaskList.safeParse({ tasks: [asked] }).success).toBe(false);
  const [row] = grokTasks([sent], bots);
  expect(row).toMatchObject({ agent: "Devin", roomId: asked.roomId, owner: { name: "helper" } });
  expect(row?.url).toBeUndefined();
  expect(grokTasks([{ ...asked, provider: "grok-bot" }], bots)[0]?.agent).toBe("Grok Bot");
  const rows = connectedTasks(devinTasks([session], bots), [row!]);
  const choices = taskChoices([], ["Devin"]);
  const byAgent = sectionsFor([], choices, filters, { group: "Agent", empty: false }, rows);
  expect(byAgent.map((g) => [g.title, g.sessions.length])).toEqual([["Devin", 2]]);
});

it("titles a Grok task by what was asked, not the bots it was sent to", () => {
  const bots = [{ name: "atlas" }, { name: "Nova" }] as unknown as TeamView["bots"];
  const title = (text: string) => grokTasks([{ ...asked, title: text }], bots)[0]?.title;
  expect(title("@atlas @nova Draft the launch email")).toBe("Draft the launch email");
  expect(title("Ask @atlas for the numbers")).toBe("Ask @atlas for the numbers");
  expect(title("@atlas @acme/ui fails to build")).toBe("@acme/ui fails to build");
  expect(title("@acme/ui fails to build")).toBe("@acme/ui fails to build");
  expect(title("@atlas")).toBe("@atlas");
  expect(title("@atlas @nova")).toBe("@atlas @nova");
  // A first line of mentions only, as the mention picker leaves it, keeps them.
  expect(title("@atlas @nova ")).toBe("@atlas @nova");
});
