import { expect, it } from "vitest";
import { parseClientMessage, parseDaemonMessage } from "./messages.ts";

const requestId = "11111111-1111-4111-8111-111111111111";
const target = { epoch: requestId, projectId: requestId };
const request = (operation: Record<string, unknown>) =>
  parseClientMessage(JSON.stringify({ type: "git.request", requestId, operation }));
const result = (outcome: Record<string, unknown>) =>
  parseDaemonMessage(JSON.stringify({ type: "git.result", requestId, outcome }));

it("accepts each review and ship request, and refuses malformed ones", () => {
  for (const operation of [
    { kind: "status", ...target, sessionId: requestId },
    { kind: "changes", ...target, scope: "last-turn", sessionId: requestId },
    { kind: "diff", ...target, scope: "branch", path: "src/a.ts", folder: "app" },
    { kind: "commit", ...target, message: "Ship it", paths: ["src/a.ts"], branch: "chat/ship" },
    { kind: "push", ...target, directory: "/home/me/app" },
    { kind: "create-pull-request", ...target, title: "Ship it", body: "", draft: true },
  ])
    expect(request(operation).success, operation.kind).toBe(true);
  for (const operation of [
    { kind: "changes", ...target, scope: "staged" },
    { kind: "commit", ...target, message: "   " },
    { kind: "commit", ...target, message: "x", paths: [] },
    { kind: "create-pull-request", ...target, title: "" },
    { kind: "push", ...target, force: true, projectId: "not-an-id" },
  ])
    expect(request(operation).success, JSON.stringify(operation)).toBe(false);
  // A title and a message arrive trimmed.
  const parsed = request({ kind: "create-pull-request", ...target, title: "  Ship it " });
  expect(
    parsed.success && parsed.data.type === "git.request" && parsed.data.operation,
  ).toMatchObject({ title: "Ship it" });
});

it("accepts each outcome", () => {
  const state = {
    root: "/home/me/app",
    branch: null,
    head: null,
    baseBranch: null,
    aheadOfBase: 0,
    upstream: null,
    remote: null,
    uncommitted: 0,
    conflicted: false,
    operation: null,
    gitHub: null,
    lastTurn: false,
  };
  const file = {
    path: "a.ts",
    change: "renamed",
    from: "b.ts",
    additions: 1,
    deletions: 0,
    binary: false,
  };
  for (const outcome of [
    { status: "status", state },
    { status: "changes", scope: "uncommitted", files: [file], truncated: false },
    { status: "diff", path: "a.ts", patch: "@@", binary: false, truncated: false },
    { status: "committed", sha: "a".repeat(40), state },
    { status: "pushed", state },
    {
      status: "pull-request-created",
      repository: "hologramxyz/concors",
      number: 7,
      url: "https://github.com/hologramxyz/concors/pull/7",
    },
    { status: "no-repository" },
    { status: "no-turn" },
    { status: "signed-out", message: "Sign in" },
    { status: "error", message: "Nothing to commit." },
  ])
    expect(result(outcome).success, outcome.status).toBe(true);
  expect(
    result({
      status: "pull-request-created",
      repository: "a/b",
      number: 7,
      url: "https://evil.example/7",
    }).success,
  ).toBe(false);
});
