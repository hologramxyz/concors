import { beforeEach, expect, it, vi } from "vitest";
import type { TeamAction, TeamOperation } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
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
    agents: [{ id: "s", projectId: "p" }],
    requestPullRequests,
    requestAgent,
  } as unknown as DaemonConnection;
  return { action, connection, requestPullRequests, requestAgent };
}
it("checks the machine binding before claiming anything", async () => {
  const { action, connection } = setup({ kind: "create_tab", name: "QA" });
  await expect(runPersonalAction(action, "another", connection)).rejects.toThrow(
    "machine you sent this request from",
  );
  expect(api.teamAction).not.toHaveBeenCalled();
});
it("merges only while a commit the bot named is still the head, with a supported method", async () => {
  const op = {
    kind: "merge_pr",
    repository: "example/repo",
    number: 8,
    sha: "a".repeat(40),
  } as const;
  const { action, connection, requestPullRequests } = setup(op);
  const detail = { status: "detail", detail: { headSha: op.sha, mergeMethods: ["rebase"] } };
  requestPullRequests.mockResolvedValueOnce({
    outcome: { ...detail, detail: { ...detail.detail, headSha: "b".repeat(40) } },
  });
  await expect(runPersonalAction(action, "mine", connection)).rejects.toThrow(
    "changed after the bot looked",
  );
  expect(requestPullRequests).toHaveBeenCalledTimes(1);
  requestPullRequests
    .mockResolvedValueOnce({ outcome: detail })
    .mockResolvedValueOnce({ outcome: { status: "updated" } });
  await expect(runPersonalAction(action, "mine", connection)).resolves.toContain("Merged");
  expect(requestPullRequests).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "merge", expectedHeadSha: op.sha, method: "rebase" }),
    expect.any(String),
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
  await expect(runPersonalAction(action, "mine", connection)).resolves.toBe("Private preview");
  expect(api.teamAction).toHaveBeenLastCalledWith("a", "mine", "p", "done", "Private preview");
  const wrong = setup({
    kind: "follow_up",
    sessionId: "other-project-session",
    instruction: "hello",
  });
  await expect(runPersonalAction(wrong.action, "mine", wrong.connection)).rejects.toThrow(
    "selected workspace",
  );
  expect(wrong.requestAgent).not.toHaveBeenCalled();
});
it("merges the head the requester's machine reads when the bot names no commit", async () => {
  const op = { kind: "merge_pr", repository: "example/repo", number: 8 } as const;
  const { action, connection, requestPullRequests } = setup(op);
  const head = "c".repeat(40);
  requestPullRequests
    .mockResolvedValueOnce({
      outcome: { status: "detail", detail: { headSha: head, mergeMethods: ["squash"] } },
    })
    .mockResolvedValueOnce({ outcome: { status: "updated" } });
  await expect(runPersonalAction(action, "mine", connection)).resolves.toContain("Merged");
  // GitHub refuses the merge if the branch moves between the read and the merge.
  expect(requestPullRequests).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "merge", expectedHeadSha: head, method: "squash" }),
    expect.any(String),
  );
  // Only reads go back to the agent.
  expect(api.teamAction).toHaveBeenLastCalledWith("a", "mine", "p", "done", undefined);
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
it("only routes Supervisor discovery to the sender's exact daemon, even with no projects", async () => {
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
  await runPersonalAction({ ...action, project: "device" }, "mine", connection);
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
