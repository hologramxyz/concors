import { expect, it } from "vitest";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { personalTasks, stageFor, taskProgress, taskSummary } from "./work";

const session: AgentInfo = {
  id: "chat",
  projectId: "project",
  provider: "codex",
  name: "Check invitations",
  directory: "/work",
  model: null,
  threadId: null,
  turnId: "turn",
  status: "idle",
  error: null,
  revision: 0,
  pending: [],
  attention: null,
  startedAt: "2026-12-13T15:00:00Z",
  updatedAt: "2026-12-13T15:00:00Z",
  turnStartedAt: null,
};
const workspace: WorkspaceSnapshot = {
  schemaVersion: 1,
  machineId: "machine",
  epoch: "epoch",
  revision: 0,
  projects: [{ id: "project", name: "Studio", directory: "/work", version: 1, tabs: [] }],
  closedProjects: [
    { id: "saved", name: "Website", directory: "/website", closedAt: session.updatedAt },
  ],
  selection: null,
};

it("includes open and saved work in recency order, ignoring untouched chats and private system sessions", () => {
  const done = { ...session, status: "done" as const };
  const agents = [
    session,
    done,
    { ...done, supervisor: true as const },
    { ...done, projectId: "elsewhere" },
    { ...done, projectId: "saved", id: "recent", updatedAt: "2026-12-14T12:00:00Z" },
  ];
  expect(personalTasks(agents, workspace).map((t) => t.project)).toEqual(["Website", "Studio"]);
  expect(personalTasks(agents, null)).toEqual([]);
});

it("follows live state, including queued and background work", () => {
  expect(stageFor({ ...session, status: "working" })).toBe("Working");
  expect(stageFor({ ...session, status: "done", backgroundAgents: 1 })).toBe("Working");
  const queue = [{ id: "q", text: "Review", queuedAt: session.startedAt, attachments: [] }];
  expect(stageFor({ ...session, queue })).toBe("Working");
  expect(stageFor({ ...session, queue, queuePaused: true })).toBe("Needs you");
  for (const status of ["needs_input", "interrupted", "failed"] as const)
    expect(stageFor({ ...session, status })).toBe("Needs you");
  expect(stageFor({ ...session, status: "done" })).toBe("Done");
});

it("shows only the matching turn's summary and prioritizes the live question", () => {
  const brief = {
    sessionId: "chat",
    turnId: "turn",
    prompt: "Review",
    reply: "**Summary:** All good.",
  };
  expect(taskSummary(session, brief)).toBe("All good.");
  expect(taskSummary({ ...session, turnId: "new" }, brief)).toBe("");
  expect(taskSummary({ ...session, id: "other" }, brief)).toBe("");
  const pending: AgentInfo["pending"] = [
    {
      id: "question",
      kind: "questions",
      turnId: "turn",
      title: "Decide",
      summary: "",
      detail: "",
      decisions: [],
      questions: [
        {
          id: "choice",
          question: "Which branch?",
          header: "Branch",
          isSecret: false,
          options: null,
        },
      ],
    },
  ];
  expect(stageFor({ ...session, status: "working", pending })).toBe("Needs you");
  expect(taskSummary({ ...session, pending }, brief)).toBe("Which branch?");
});

it("keeps background work and queued messages on one session card", () => {
  const queue = [{ id: "q", text: "Review", queuedAt: session.startedAt, attachments: [] }];
  const agent = { ...session, status: "done" as const, backgroundAgents: 2, queue };
  const cards = personalTasks([agent], workspace);
  expect(cards.map(taskProgress)).toEqual(["2 background agents · 1 queued"]);
  expect(personalTasks([{ ...agent, queuePaused: true }], workspace).map(taskProgress)).toEqual([
    "",
  ]);
  expect(
    personalTasks([{ ...agent, backgroundAgents: 1, queue: [] }], workspace).map(taskProgress),
  ).toEqual(["1 background agent"]);
  expect(
    personalTasks([{ ...agent, backgroundAgents: 0, queue: [] }], workspace).map(taskProgress),
  ).toEqual([""]);
});
