import { describe, expect, it } from "vitest";
import { AgentInfoSchema } from "./agents.ts";
import { parseClientMessage, parseDaemonMessage } from "./messages.ts";
import {
  changedFilesLabel,
  readyForReview,
  SessionChangesOperationSchema,
  type SessionChangesSummary,
} from "./session-changes.ts";

const id = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const now = "2026-12-02T10:00:00.000Z";
const changes: SessionChangesSummary = { files: 3, added: 40, removed: 2, updatedAt: now };
const agent = {
  id,
  projectId: id,
  provider: "codex",
  name: "Fix the header",
  directory: "/repo",
  model: null,
  threadId: null,
  turnId: null,
  status: "done",
  error: null,
  startedAt: now,
  turnStartedAt: null,
  updatedAt: now,
  revision: 1,
  pending: [],
};

describe("session changes", () => {
  it("lists a finished session with uncommitted changes as ready for review", () => {
    expect(readyForReview({ ...agent, changes })).toBe(true);
    expect(readyForReview({ ...agent, status: "idle", changes })).toBe(true);
    expect(readyForReview({ ...agent, status: "interrupted", changes })).toBe(true);
    // Still working, or waiting on the person: not yet.
    expect(readyForReview({ ...agent, status: "working", changes })).toBe(false);
    expect(readyForReview({ ...agent, status: "needs_input", changes })).toBe(false);
    expect(readyForReview({ ...agent, pending: [{}], changes })).toBe(false);
    // Nothing left to commit.
    expect(readyForReview(agent)).toBe(false);
    expect(readyForReview({ ...agent, changes: { ...changes, files: 0 } })).toBe(false);
  });

  it("names the count in plain words", () => {
    expect(changedFilesLabel(1)).toBe("1 file changed");
    expect(changedFilesLabel(4)).toBe("4 files changed");
  });

  it("adds its fields to a session row without breaking clients that predate them", () => {
    const row = {
      ...agent,
      changes,
      fileOverlaps: [{ id: other, sessionId: other, path: "src/app.ts", createdAt: now }],
    };
    expect(AgentInfoSchema.parse(row)).toMatchObject({
      changes,
      fileOverlaps: [{ path: "src/app.ts", waiting: false }],
    });
    // An older client's schema has neither field: it reads the row and drops them.
    const older = AgentInfoSchema.omit({ changes: true, fileOverlaps: true });
    const parsed = older.parse(row) as Record<string, unknown>;
    expect(parsed["changes"]).toBeUndefined();
    expect(parsed["fileOverlaps"]).toBeUndefined();
    // And a row without them, from an older daemon, is still valid.
    expect(AgentInfoSchema.parse(agent).changes).toBeUndefined();
  });

  it("checks branch names before they reach Git", () => {
    const openPr = (branch: string) =>
      SessionChangesOperationSchema.safeParse({
        kind: "open-pr",
        sessionId: id,
        paths: ["a.ts"],
        message: "Fix",
        title: "Fix",
        branch,
      }).success;
    expect(openPr("fix/header-2")).toBe(true);
    for (const bad of ["has space", "-flag", "a..b", "ends.", "a~b", "x:y", "tab\there", "a\u0001"])
      expect(openPr(bad)).toBe(false);
  });

  it("travels in the client and daemon envelopes", () => {
    expect(
      parseClientMessage({
        type: "changes.request",
        requestId: id,
        operation: { kind: "commit", sessionId: id, paths: ["a.ts"], message: "Fix" },
      }).success,
    ).toBe(true);
    expect(
      parseDaemonMessage({
        type: "changes.result",
        requestId: id,
        outcome: { status: "committed", sha: "a".repeat(40), branch: "main", files: 1 },
      }).success,
    ).toBe(true);
    // An operation kind this protocol does not know is refused, not guessed.
    expect(
      parseClientMessage({
        type: "changes.request",
        requestId: id,
        operation: { kind: "push", sessionId: id },
      }).success,
    ).toBe(false);
  });
});
