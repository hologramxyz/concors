import { beforeEach, expect, it, vi } from "vitest";
import type { TeamAction, TeamOperation } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import { api } from "@/auth/api";
import { needsConfirmation, runPersonalAction } from "./machine";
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
    "machine and workspace",
  );
  expect(api.teamAction).not.toHaveBeenCalled();
});
it("requires the head the user confirmed and uses the repository's supported merge method", async () => {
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
  await expect(runPersonalAction(action, "mine", connection, op.sha)).rejects.toThrow(
    "Review it again before merging",
  );
  expect(requestPullRequests).toHaveBeenCalledTimes(1);
  // A commit the bot named is not enough on its own: the requester has to confirm it.
  requestPullRequests.mockResolvedValueOnce({ outcome: detail });
  await expect(runPersonalAction(action, "mine", connection)).rejects.toThrow("Review it again");
  // Nor can the requester confirm a different commit from the one the bot asked to merge.
  requestPullRequests.mockResolvedValueOnce({ outcome: detail });
  await expect(runPersonalAction(action, "mine", connection, "c".repeat(40))).rejects.toThrow(
    "Review it again",
  );
  expect(requestPullRequests).toHaveBeenCalledTimes(3);
  requestPullRequests
    .mockResolvedValueOnce({ outcome: detail })
    .mockResolvedValueOnce({ outcome: { status: "updated" } });
  await expect(runPersonalAction(action, "mine", connection, op.sha)).resolves.toContain("Merged");
  expect(requestPullRequests).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "merge", expectedHeadSha: op.sha, method: "rebase" }),
    expect.any(String),
  );
});
it("keeps replies local and rejects session IDs from outside the selected workspace", async () => {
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
  await expect(runPersonalAction(action, "mine", connection)).resolves.toBe("Private preview");
  expect(api.teamAction).toHaveBeenLastCalledWith("a", "mine", "p", "done");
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
it("merges a bot's request at the commit the requester confirmed, and only that one", async () => {
  const op = { kind: "merge_pr", repository: "example/repo", number: 8 } as const;
  const { action, connection, requestPullRequests } = setup(op);
  const head = "c".repeat(40);
  const detail = { status: "detail", detail: { headSha: head, mergeMethods: ["squash"] } };
  // Without a confirmed commit nothing merges.
  requestPullRequests.mockResolvedValueOnce({ outcome: detail });
  await expect(runPersonalAction(action, "mine", connection)).rejects.toThrow("Review it again");
  // A commit pushed after the requester looked is not merged either.
  requestPullRequests.mockResolvedValueOnce({ outcome: detail });
  await expect(runPersonalAction(action, "mine", connection, "d".repeat(40))).rejects.toThrow(
    "Review it again",
  );
  requestPullRequests
    .mockResolvedValueOnce({ outcome: detail })
    .mockResolvedValueOnce({ outcome: { status: "updated" } });
  await expect(runPersonalAction(action, "mine", connection, head)).resolves.toContain("Merged");
  expect(requestPullRequests).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "merge", expectedHeadSha: head, method: "squash" }),
    expect.any(String),
  );
});
it("asks before anything a coding agent is told to do, and lays out tabs on its own", () => {
  expect(
    needsConfirmation({ kind: "start_session", name: "QA", provider: "codex", instruction: "x" }),
  ).toBe(true);
  expect(needsConfirmation({ kind: "follow_up", sessionId: "s", instruction: "x" })).toBe(true);
  expect(
    needsConfirmation({ kind: "review_pr", repository: "a/b", number: 1, provider: "claude" }),
  ).toBe(true);
  expect(needsConfirmation({ kind: "interrupt_session", sessionId: "s" })).toBe(true);
  expect(needsConfirmation({ kind: "merge_pr", repository: "a/b", number: 1 })).toBe(true);
  expect(needsConfirmation({ kind: "create_tab", name: "QA" })).toBe(false);
  expect(needsConfirmation({ kind: "read_session", sessionId: "s" })).toBe(false);
});
