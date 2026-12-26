import { expect, it } from "vitest";
import { devinSessions, type TeamView } from "@concors/api-client";
import { devinSummary, devinTasks } from "./devin-tasks";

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
