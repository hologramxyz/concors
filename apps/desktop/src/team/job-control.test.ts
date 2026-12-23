import { beforeEach, expect, it, vi } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import type { BotJob } from "@concors/api-client";
import { api } from "@/auth/api";
import { takeOverJob } from "./job-control";

vi.mock("@/auth/api", () => ({ api: { botJobs: vi.fn(), updateBotJob: vi.fn() } }));
beforeEach(() => vi.resetAllMocks());
const agent = {
  id: "s",
  botStart: { teamId: "team", userId: "me", botId: "bot", actionId: "a", jobId: "job" },
} as AgentInfo;
const job: BotJob = {
  id: "job",
  teamId: "team",
  hostId: "me",
  roomId: "room",
  threadId: "root",
  botId: "bot",
  goal: "Review",
  doneWhen: "Reviewed",
  steps: 1,
  maxSteps: 2,
  autoContinue: true,
  createdAt: "now",
  updatedAt: "now",
  progress: "Reviewing",
  status: "working",
  actions: ["a"],
  sessions: ["s"],
};

it("only pauses the bound request when the host takes over", async () => {
  vi.mocked(api.botJobs).mockResolvedValue({ jobs: [job] });
  await takeOverJob(agent, "me");
  expect(api.updateBotJob).toHaveBeenCalledExactlyOnceWith("team", "job", { kind: "pause" });
});
it("leaves legacy, unrelated, paused and closed requests alone", async () => {
  await takeOverJob({ ...agent, botStart: undefined }, "me");
  await takeOverJob(agent, "other");
  expect(api.botJobs).not.toHaveBeenCalled();
  for (const other of [
    { ...job, actions: ["other"] },
    { ...job, hostId: "other" },
    ...(["paused", "done", "stuck", "stopped"] as const).map((status) => ({ ...job, status })),
  ]) {
    vi.mocked(api.botJobs).mockResolvedValue({ jobs: [other] });
    await takeOverJob(agent, "me");
  }
  expect(api.updateBotJob).not.toHaveBeenCalled();
});
it("propagates a failed pause so the composer can restore the draft", async () => {
  vi.mocked(api.botJobs).mockResolvedValue({ jobs: [job] });
  vi.mocked(api.updateBotJob).mockRejectedValue(new Error("Offline"));
  await expect(takeOverJob(agent, "me")).rejects.toThrow("Offline");
});

it("pauses a direct assignment on an existing chat without a bot origin", async () => {
  const chat = { ...agent, projectId: "p", botStart: undefined };
  const direct = { ...job, projectId: "p" };
  await takeOverJob(chat, "me", { ...direct, projectId: "other" });
  await takeOverJob(chat, "me", { ...direct, sessions: ["other"] });
  await takeOverJob(chat, "other", direct);
  expect(api.updateBotJob).not.toHaveBeenCalled();
  await takeOverJob(chat, "me", direct);
  expect(api.updateBotJob).toHaveBeenCalledExactlyOnceWith("team", "job", { kind: "pause" });
});
