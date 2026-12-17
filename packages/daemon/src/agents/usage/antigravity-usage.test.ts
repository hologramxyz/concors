import { expect, it } from "vitest";
import { readAntigravityPlanUsage } from "./antigravity-usage.ts";

/** What `agy usage --json` printed for a Google AI Pro account, December 2026. */
const report = (groups: object[]) => ({
  conversation_id: "",
  status: "SUCCESS",
  response: "Gemini Models\tWeekly Limit Remaining\t96%\t2026-12-14T03:29:53Z\n",
  command: { name: "usage", data: { description: "Within each group…", groups } },
});
const gemini = {
  name: "Gemini Models",
  description: "Models within this group: Gemini 4 Hydrogen",
  buckets: [
    {
      id: "gemini-weekly",
      name: "Weekly Limit Remaining",
      window: "weekly",
      remaining_fraction: 0.9602439999580383,
      reset_time: "2026-12-14T03:29:53Z",
    },
  ],
};

it("reads the weekly limit Antigravity reports as what has been used of it", () => {
  expect(readAntigravityPlanUsage(report([gemini]), 1)).toEqual({
    provider: "antigravity",
    status: "available",
    planLabel: null,
    message: null,
    windows: [
      {
        id: "gemini-weekly",
        label: "Weekly",
        usedPercent: 4,
        resetsAt: "2026-12-14T03:29:53.000Z",
      },
    ],
    fetchedAt: 1,
  });
});

it("names each group's bar when models are limited in more than one group", () => {
  const claude = {
    name: "Claude Models",
    buckets: [
      {
        id: "claude-weekly",
        name: "Weekly Limit Remaining",
        window: "weekly",
        remaining_fraction: 0,
      },
    ],
  };
  expect(
    readAntigravityPlanUsage(report([gemini, claude])).windows.map((w) => [
      w.label,
      w.usedPercent,
      w.resetsAt,
    ]),
  ).toEqual([
    ["Weekly · Gemini", 4, "2026-12-14T03:29:53.000Z"],
    ["Weekly · Claude", 100, null],
  ]);
});

it("says so when the report is not one", () => {
  expect(readAntigravityPlanUsage({ status: "ERROR" }).status).toBe("error");
  expect(readAntigravityPlanUsage("nonsense").status).toBe("error");
});
