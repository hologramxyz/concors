import { describe, expect, it, vi } from "vitest";
import type { ControlClaim } from "@concors/api-client";
import { runControl, scopeChanged } from "./devin-control";

vi.mock("@/auth/api", () => ({ api: {} }));

const shared = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const chat = "33333333-3333-4333-8333-333333333333";
const elsewhere = "44444444-4444-4444-8444-444444444444";
const supervisor = "55555555-5555-4555-8555-555555555555";
const bot = { id: "66666666-6666-4666-8666-666666666666", name: "Devin", teamId: shared };

function machine() {
  const requestAgent = vi.fn(async (operation: { kind: string }) => ({
    outcome: {
      status: "ok",
      conversation: {
        agent: { id: "77777777-7777-4777-8777-777777777777" },
        items:
          operation.kind === "read"
            ? [
                { kind: "user", text: "Private prompt" },
                { kind: "assistant", text: "Done." },
              ]
            : [],
      },
    },
  }));
  const executeWorkspace = vi.fn(async () => ({ outcome: { status: "ok" } }));
  const c = {
    state: { status: "ready", daemon: { capabilities: [] } },
    workspace: {
      epoch: "e",
      machineId: "d",
      projects: [
        { id: shared, name: "Shared", version: 3 },
        { id: other, name: "Private", version: 1 },
      ],
    },
    agents: [
      { id: chat, projectId: shared, name: "Fix login", status: "idle", provider: "codex" },
      { id: elsewhere, projectId: other, name: "Secrets", status: "idle", provider: "codex" },
      { id: supervisor, projectId: shared, name: "Supervisor", status: "idle", supervisor: true },
    ],
    requestAgent,
    executeWorkspace,
    requestSupervisor: vi.fn(),
  };
  const run = (operation: ControlClaim["operation"], projects = [shared]) =>
    runControl({ id: chat, operation, projects, bot }, "user", c as never);
  return { run, requestAgent, executeWorkspace };
}

describe("Devin chat control on this machine", () => {
  it("lists only the shared projects and their own chats", async () => {
    const { run } = machine();
    expect(JSON.parse(await run({ kind: "workspaces" }))).toEqual({
      workspaces: [{ id: shared, name: "Shared" }],
    });
    const { sessions } = JSON.parse(
      await run({ kind: "sessions", projectId: shared, offset: 0 }),
    ) as { sessions: { id: string }[] };
    expect(sessions.map((s) => s.id)).toEqual([chat]);
  });

  it("refuses a project that is not shared, whatever the server sent", async () => {
    const { run, requestAgent, executeWorkspace } = machine();
    await expect(run({ kind: "sessions", projectId: other, offset: 0 })).rejects.toThrow(
      "not shared",
    );
    await expect(
      run({ kind: "start", projectId: other, name: "x", provider: "codex", text: "go" }),
    ).rejects.toThrow("not shared");
    expect(requestAgent).not.toHaveBeenCalled();
    expect(executeWorkspace).not.toHaveBeenCalled();
  });

  it("refuses a chat from another project, and Supervisor's chat", async () => {
    const { run, requestAgent } = machine();
    for (const sessionId of [elsewhere, supervisor]) {
      await expect(run({ kind: "read", projectId: shared, sessionId })).rejects.toThrow();
      await expect(
        run({ kind: "send", projectId: shared, sessionId, text: "hi" }),
      ).rejects.toThrow();
    }
    expect(requestAgent).not.toHaveBeenCalled();
  });

  it("reads agent replies only and queues a message in a shared chat", async () => {
    const { run, requestAgent } = machine();
    const read = await run({ kind: "read", projectId: shared, sessionId: chat });
    expect(JSON.parse(read)).toMatchObject({ status: "idle", replies: "Done." });
    expect(read).not.toContain("Private prompt");
    await run({ kind: "send", projectId: shared, sessionId: chat, text: "Continue" });
    expect(requestAgent.mock.calls.at(-1)![0]).toEqual({
      kind: "queue-add",
      sessionId: chat,
      text: "Continue",
    });
  });

  it("starts a normal chat owned by the bot", async () => {
    const { run, requestAgent, executeWorkspace } = machine();
    await run({ kind: "start", projectId: shared, name: "Tests", provider: "claude", text: "go" });
    expect(executeWorkspace).toHaveBeenCalledTimes(1);
    expect(requestAgent.mock.calls[0]![0]).toMatchObject({
      kind: "start",
      projectId: shared,
      provider: "claude",
      botStart: { botId: bot.id, teamId: bot.teamId, userId: "user" },
    });
    expect(requestAgent.mock.calls[1]![0]).toMatchObject({ kind: "queue-add", text: "go" });
  });
});

describe("scopeChanged", () => {
  const scope = { machine: "local", daemonId: "d", projects: [shared] };
  it("is unchanged only for the same projects on the same daemon", () => {
    expect(scopeChanged(scope, "d", [shared])).toBe(false);
    expect(scopeChanged(scope, "d", [shared, other])).toBe(true);
    expect(scopeChanged(scope, "other", [shared])).toBe(true);
    expect(scopeChanged(null, "d", [shared])).toBe(true);
  });
});
