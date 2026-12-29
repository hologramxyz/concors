import { resumeReports } from "./reports";
import { beforeEach, expect, it, vi } from "vitest";
import {
  ApiError,
  ApiNetworkError,
  type TeamAction,
  type TeamOperation,
} from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import { QUEUED_COMPLETION_CAPABILITY } from "@concors/protocol";
import { api } from "@/auth/api";
import { runPersonalAction } from "./machine";
vi.mock("@/auth/api", () => ({ api: { teamAction: vi.fn() } }));
beforeEach(() => vi.resetAllMocks());
function setup(operation: TeamOperation) {
  const action: TeamAction = {
    id: "a",
    turnId: "t",
    project: "p",
    machine: "mine",
    status: "pending",
    operation,
  };
  vi.mocked(api.teamAction).mockResolvedValue({ id: action.id, operation });
  const requestPullRequests = vi.fn(),
    requestAgent = vi.fn();
  const connection = {
    state: { status: "ready" },
    workspace: { epoch: "e", projects: [{ id: "p", version: 1, name: "App" }] },
    agents: [{ id: "s", projectId: "p", status: "needs_input", pending: [] }],
    requestPullRequests,
    requestAgent,
  } as unknown as DaemonConnection;
  return { action, connection, requestPullRequests, requestAgent };
}
it("does not let a managed bot read or send work to a personal agent bot", async () => {
  for (const operation of [
    { kind: "read_session", sessionId: "s" },
    { kind: "follow_up", sessionId: "s", instruction: "draft" },
  ] as const) {
    for (const data of [{ personalBot: { id: "bot" } }, { privateBotHistory: true }]) {
      const { action, connection, requestAgent } = setup(operation);
      Object.assign(connection.agents[0]!, data);
      await expect(runPersonalAction(action, "mine", connection)).rejects.toThrow(
        "does not belong",
      );
      expect(requestAgent).not.toHaveBeenCalled();
    }
  }
});
it("checks the machine binding before claiming anything", async () => {
  const { action, connection } = setup({ kind: "create_tab", name: "QA" });
  await expect(runPersonalAction(action, "another", connection)).rejects.toThrow(
    "machine you sent this request from",
  );
  expect(api.teamAction).not.toHaveBeenCalled();
});
it.each([
  [undefined, undefined, undefined],
  ["bot-id", undefined, undefined],
  ["bot-id", "room", undefined],
  ["bot-id", "room", "job"],
])("records a claimed start with bot %s and origin %s", async (botId, roomId, jobId) => {
  const operation = {
    kind: "start_session",
    name: "QA",
    provider: "codex",
    instruction: "Check onboarding",
  } as const;
  const { action, connection, requestAgent } = setup(operation);
  Object.assign(connection.state, { daemon: { capabilities: [] } });
  const executeWorkspace = vi.fn().mockResolvedValue({ outcome: { status: "accepted" } });
  Object.assign(connection, { executeWorkspace, bindTeamBoard: vi.fn() });
  vi.mocked(api.teamAction).mockResolvedValue({
    id: action.id,
    operation,
    teamId: "team",
    userId: "user",
    ...(botId ? { botId } : {}),
    ...(jobId ? { jobId, bindSession: true } : {}),
    ...(roomId ? { roomId } : {}),
  });
  requestAgent.mockResolvedValue({
    outcome: { status: "ok", conversation: { agent: { id: "s" } } },
  });
  vi.stubGlobal("window", new EventTarget());
  const stop = resumeReports("user", vi.fn());
  try {
    await expect(runPersonalAction(action, "mine", connection)).resolves.toBe("Started QA in App");
  } finally {
    stop();
    vi.unstubAllGlobals();
  }
  expect(api.teamAction).toHaveBeenLastCalledWith(
    "a",
    "mine",
    "p",
    "done",
    undefined,
    ...(jobId ? ["s"] : []),
  );
  const start = requestAgent.mock.calls[0]?.[0];
  expect(start).toMatchObject({ kind: "start", provider: "codex" });
  if (botId)
    expect(start.botStart).toEqual({
      actionId: "a",
      ...(jobId ? { jobId } : {}),
      teamId: "team",
      userId: "user",
      botId,
      ...(roomId ? { roomId } : {}),
    });
  else expect(start).not.toHaveProperty("botStart");
  expect(requestAgent.mock.calls[1]?.[0]).toEqual({
    kind: "queue-add",
    sessionId: "s",
    text: operation.instruction,
  });
});
it("queues a bot follow-up with the exact action ID on a supporting daemon", async () => {
  const { action, connection, requestAgent } = setup({
    kind: "follow_up",
    sessionId: "s",
    instruction: "Audit this.",
  });
  Object.assign(connection.state, { daemon: { capabilities: [QUEUED_COMPLETION_CAPABILITY] } });
  Object.assign(connection.workspace!, { machineId: "daemon" });
  vi.mocked(api.teamAction).mockResolvedValue({
    id: action.id,
    operation: action.operation,
    userId: "owner",
  });
  requestAgent.mockResolvedValueOnce({ outcome: { status: "ok" } });
  await expect(runPersonalAction(action, "mine", connection)).resolves.toBe("Completed on App");
  expect(requestAgent).toHaveBeenCalledExactlyOnceWith(
    { kind: "queue-add", sessionId: "s", text: "Audit this.", trackCompletion: true },
    action.id,
  );
});
it("merges only while a commit the bot named is still the head, with a supported method", async () => {
  const op = {
    kind: "merge_pr",
    repository: "example/repo",
    number: 8,
    sha: "a".repeat(40),
  } as const;
  const { action, connection, requestPullRequests } = setup(op);
  const approval = {
    repository: op.repository,
    number: op.number,
    method: "rebase",
    expectedHeadSha: op.sha,
  } as const;
  await expect(
    runPersonalAction(action, "mine", connection, { ...approval, expectedHeadSha: "b".repeat(40) }),
  ).rejects.toThrow("changed after the bot looked");
  expect(api.teamAction).not.toHaveBeenCalled();
  requestPullRequests.mockResolvedValueOnce({ outcome: { status: "updated" } });
  await expect(runPersonalAction(action, "mine", connection, approval)).resolves.toContain(
    "Merged",
  );
  expect(requestPullRequests).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "merge", expectedHeadSha: op.sha, method: "rebase" }),
    expect.any(String),
  );
});
it("reports waiting state without echoing login commands or private provider details", async () => {
  const { action, connection, requestAgent } = setup({ kind: "read_session", sessionId: "s" });
  requestAgent.mockResolvedValue({
    outcome: {
      status: "ok",
      conversation: {
        items: [{ kind: "assistant", text: "Please run /login for private@example.com" }],
      },
    },
  });
  await expect(runPersonalAction(action, "mine", connection)).resolves.toBe(
    "Session status: needs_input\nThe session owner needs to sign in again.",
  );
});
it("sends what a read returned to the agent, and rejects sessions outside the workspace", async () => {
  const { action, connection, requestAgent } = setup({ kind: "read_session", sessionId: "s" });
  requestAgent.mockResolvedValue({
    outcome: {
      status: "ok",
      conversation: {
        items: [
          { kind: "assistant", text: "Private preview" },
          { kind: "tool", text: "Private tool data" },
        ],
      },
    },
  });
  // Only the agent's replies are read back, never tool output.
  await expect(runPersonalAction(action, "mine", connection)).resolves.toBe(
    "Session status: needs_input\nPrivate preview",
  );
  expect(api.teamAction).toHaveBeenLastCalledWith(
    "a",
    "mine",
    "p",
    "done",
    "Session status: needs_input\nPrivate preview",
  );
  const wrong = setup({
    kind: "follow_up",
    sessionId: "other-project-session",
    instruction: "hello",
  });
  await expect(runPersonalAction(wrong.action, "mine", wrong.connection)).rejects.toThrow(
    "selected project",
  );
  expect(wrong.requestAgent).not.toHaveBeenCalled();
});
it("requires the approved commit and method even when the bot names no commit", async () => {
  const op = { kind: "merge_pr", repository: "example/repo", number: 8 } as const;
  const { action, connection, requestPullRequests } = setup(op);
  await expect(runPersonalAction(action, "mine", connection)).rejects.toThrow(
    "Review this pull request",
  );
  await expect(runPersonalAction(action, "mine", connection, "manual")).rejects.toThrow(
    "Review this pull request",
  );
  expect(api.teamAction).not.toHaveBeenCalled();
  const approval = {
    repository: op.repository,
    number: op.number,
    expectedHeadSha: "c".repeat(40),
    method: "squash",
  } as const;
  requestPullRequests.mockResolvedValueOnce({
    outcome: { status: "error", message: "Head changed" },
  });
  await expect(runPersonalAction(action, "mine", connection, approval)).rejects.toThrow(
    "Head changed",
  );
  // No second read or retry that might pick up unreviewed commits.
  expect(requestPullRequests).toHaveBeenCalledTimes(1);
  expect(requestPullRequests).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "merge", ...approval }),
    expect.any(String),
  );
  expect(api.teamAction).toHaveBeenNthCalledWith(1, "a", "mine", "p", "manual");
  expect(api.teamAction).toHaveBeenLastCalledWith("a", "mine", "p", "failed", undefined);
});
it("rejects a different target in the claim response", async () => {
  const op = { kind: "merge_pr", repository: "example/repo", number: 8 } as const;
  const { action, connection, requestPullRequests } = setup(op);
  vi.mocked(api.teamAction).mockResolvedValueOnce({
    id: action.id,
    operation: { ...op, number: 9 },
  });
  await expect(
    runPersonalAction(action, "mine", connection, {
      repository: op.repository,
      number: op.number,
      expectedHeadSha: "c".repeat(40),
      method: "squash",
    }),
  ).rejects.toThrow("Review this pull request");
  expect(requestPullRequests).not.toHaveBeenCalled();
});
it("bounds the entire PR result before reporting completion, including its metadata", async () => {
  const { action, connection, requestPullRequests } = setup({
    kind: "inspect_pr",
    repository: "example/repo",
    number: 1,
  });
  const body = "x".repeat(20_000);
  requestPullRequests.mockResolvedValue({
    outcome: {
      status: "detail",
      detail: { title: "Launch", state: "open", review: "approved", headSha: "a".repeat(40), body },
    },
  });
  const local = await runPersonalAction(action, "mine", connection);
  expect(local).toContain(body);
  expect(api.teamAction).toHaveBeenLastCalledWith("a", "mine", "p", "done", local.slice(0, 8000));
});
it("only routes bot discovery to the sender's exact daemon, even with no projects", async () => {
  const { action, connection } = setup({
    kind: "concors_control",
    operation: { kind: "workspaces" },
  });
  const requestSupervisor = vi
    .fn()
    .mockResolvedValue({ outcome: { status: "ok", discovery: '{"workspaces":[]}' } });
  Object.assign(connection, {
    state: { status: "ready", daemon: { capabilities: ["team-discovery-v1"] } },
    workspace: { epoch: "e", machineId: "device", projects: [] },
    requestSupervisor,
  });
  await expect(runPersonalAction(action, "mine", connection)).rejects.toThrow("machine changed");
  expect(api.teamAction).not.toHaveBeenCalled();
  const claimed = vi.fn();
  const local = await runPersonalAction(
    { ...action, project: "device" },
    "mine",
    connection,
    undefined,
    claimed,
  );
  expect(claimed).toHaveBeenCalledOnce();
  expect(local).not.toContain("workspaces");
  expect(requestSupervisor).toHaveBeenCalledWith(
    { kind: "team-discovery", operation: { kind: "workspaces" } },
    expect.any(String),
  );
  expect(api.teamAction).toHaveBeenLastCalledWith(
    "a",
    "mine",
    "device",
    "done",
    '{"workspaces":[]}',
  );
});

it("retries a transient discovery claim once and stops if another app claimed it", async () => {
  const { action, connection } = setup({
    kind: "concors_control",
    operation: { kind: "workspaces" },
  });
  Object.assign(connection, {
    workspace: { machineId: "p", projects: [] },
    state: { status: "ready", daemon: {} },
  });
  const claim = vi.mocked(api.teamAction);
  claim.mockRejectedValueOnce(new ApiError(503, "Try again"));
  const onClaim = vi.fn();
  await runPersonalAction(action, "mine", connection, undefined, onClaim);
  expect(onClaim).toHaveBeenCalledOnce();
  expect(claim.mock.calls.map((call) => call[3])).toEqual(["claimed", "claimed", "done"]);
  for (const [error, attempts] of [
    [new ApiError(409, "Already claimed"), 1],
    [new ApiNetworkError("https://api.example", "Offline"), 2],
  ] as const) {
    claim.mockClear().mockRejectedValue(error);
    await expect(runPersonalAction(action, "mine", connection, undefined, onClaim)).rejects.toBe(
      error,
    );
    expect(claim).toHaveBeenCalledTimes(attempts);
    expect(onClaim).toHaveBeenCalledOnce();
  }
});
