import { describe, expect, it, vi } from "vitest";
import { ApiError, type ControlClaim } from "@concors/api-client";
import { api } from "@/auth/api";
import { ONE_MACHINE, controlFailure, runControl, takes, watchControl } from "./devin-control";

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
  const run = (operation: ControlClaim["operation"]) =>
    runControl({ id: chat, operation, bot }, "user", c as never);
  return {
    c: c as never,
    run,
    requestAgent,
    executeWorkspace,
    agents: c.agents as { tabName?: string }[],
  };
}

describe("Devin chat control on this machine", () => {
  it("lists this machine's projects and each one's own chats", async () => {
    const { run } = machine();
    expect(JSON.parse(await run({ kind: "workspaces" }))).toEqual({
      machine: "",
      note: ONE_MACHINE,
      workspaces: [
        { id: shared, name: "Shared" },
        { id: other, name: "Private" },
      ],
    });
    const { sessions } = JSON.parse(
      await run({ kind: "sessions", projectId: shared, offset: 0 }),
    ) as { sessions: { id: string }[] };
    expect(sessions.map((s) => s.id)).toEqual([chat]);
  });

  it("refuses a project that is not on this machine, whatever the server sent", async () => {
    const { run, requestAgent, executeWorkspace } = machine();
    const absent = "99999999-9999-4999-8999-999999999999";
    await expect(run({ kind: "sessions", projectId: absent, offset: 0 })).rejects.toThrow(
      "not on this machine",
    );
    await expect(
      run({ kind: "start", projectId: absent, name: "x", provider: "codex", text: "go" }),
    ).rejects.toThrow("not on this machine");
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

describe("watchControl", () => {
  it("runs nothing when access was cut off after the claim", async () => {
    const { c, requestAgent, executeWorkspace } = machine();
    const settle = vi.fn(async () => undefined);
    Object.assign(api, {
      controlActions: vi.fn(async () => ({
        active: true,
        actions: [{ id: "a", operation: { kind: "workspaces" } }],
      })),
      claimControlAction: vi.fn(async () => ({
        id: "a",
        bot,
        operation: { kind: "send", projectId: shared, sessionId: chat, text: "Go" },
      })),
      beginControlAction: vi.fn(async () => {
        throw new Error("Request unavailable");
      }),
      settleControlAction: settle,
    });
    const stop = watchControl("u", "local", c);
    await vi.waitFor(() => expect(api.beginControlAction).toHaveBeenCalledWith("a"));
    await new Promise((done) => setTimeout(done, 20));
    stop();
    expect(requestAgent).not.toHaveBeenCalled();
    expect(executeWorkspace).not.toHaveBeenCalled();
    expect(settle).not.toHaveBeenCalled();
  });
});

describe("takes", () => {
  it("leaves a request for a project on another machine to the app open there", () => {
    const here = [{ id: shared }];
    expect(takes({ kind: "workspaces" }, here)).toBe(true);
    expect(takes({ kind: "workspaces" }, here, false)).toBe(false);
    expect(takes({ kind: "read", projectId: shared, sessionId: chat }, here, false)).toBe(true);
    expect(takes({ kind: "read", projectId: shared, sessionId: chat }, here)).toBe(true);
    expect(takes({ kind: "read", projectId: other, sessionId: chat }, here)).toBe(false);
  });

  it("refuses a message that would run as a command", async () => {
    const { run, requestAgent, executeWorkspace } = machine();
    await expect(
      run({ kind: "send", projectId: shared, sessionId: chat, text: " /clear" }),
    ).rejects.toThrow("Commands cannot be sent");
    await expect(
      run({ kind: "start", projectId: shared, name: "New", provider: "codex", text: "/compact" }),
    ).rejects.toThrow("Commands cannot be sent");
    expect(requestAgent).not.toHaveBeenCalled();
    expect(executeWorkspace).not.toHaveBeenCalled();
  });

  it("searches and pages chat names on a daemon without discovery", async () => {
    const { run } = machine();
    const list = async (query: string, offset = 0) =>
      JSON.parse(await run({ kind: "sessions", projectId: shared, query, offset }));
    expect((await list("LOGIN")).sessions.map((s: { id: string }) => s.id)).toEqual([chat]);
    expect(await list("nothing")).toEqual({ sessions: [], nextOffset: null });
    const named = machine();
    named.agents[0]!.tabName = "Sign-in";
    expect(
      JSON.parse(await named.run({ kind: "sessions", projectId: shared, query: "sign", offset: 0 }))
        .sessions,
    ).toEqual([expect.objectContaining({ id: chat, name: "Sign-in" })]);
    expect((await list("", 40)).sessions).toEqual([]);
  });

  it("looks back past pages of tool steps for the last replies", async () => {
    const { run, requestAgent } = machine();
    requestAgent.mockImplementation((async (operation: { before?: number }) => ({
      outcome: {
        status: "ok",
        conversation:
          operation.before === undefined
            ? { items: [{ kind: "tool", position: 9, text: "ran" }], hasMore: true }
            : { items: [{ kind: "assistant", position: 2, text: "Earlier." }], hasMore: false },
      },
    })) as never);
    const read = JSON.parse(await run({ kind: "read", projectId: shared, sessionId: chat }));
    expect(read.replies).toBe("Earlier.");
    expect(requestAgent).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "read", before: 9 }),
      expect.any(String),
    );
  });

  it("closes the tab it made when the chat does not start", async () => {
    const { run, requestAgent, executeWorkspace } = machine();
    requestAgent.mockResolvedValue({ outcome: { status: "error", message: "No CLI" } } as never);
    await expect(
      run({ kind: "start", projectId: shared, name: "New", provider: "codex", text: "Go" }),
    ).rejects.toThrow("No CLI");
    const kinds = (
      executeWorkspace.mock.calls as unknown as [{ operation: { kind: string } }][]
    ).map(([command]) => command.operation.kind);
    expect(kinds).toEqual(["tab.create", "tab.close"]);
  });
});

describe("a refused change to chat access", () => {
  const fallback = "Couldn’t turn chat access on. Try again.";
  it("shows the server's reason, and the caller's line for anything else", () => {
    const reason =
      "Chat access stays off while this bot is in a channel. Remove it from the channel first.";
    expect(controlFailure(new ApiError(409, reason), fallback)).toBe(reason);
    const phone = new ApiError(400, "Use the desktop app.", "MOBILE_FEATURE_UNAVAILABLE");
    expect(controlFailure(phone, fallback)).toBe("Use the desktop app.");
    expect(controlFailure(new ApiError(500, "Internal Server Error"), fallback)).toBe(fallback);
    expect(controlFailure(new ApiError(409, ""), fallback)).toBe(fallback);
    expect(controlFailure(new TypeError("Failed to fetch"), fallback)).toBe(fallback);
  });
});
