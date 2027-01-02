import { afterEach, expect, it, vi } from "vitest";
import type { DaemonConnection } from "@concors/daemon-client";
import { QUEUED_COMPLETION_CAPABILITY } from "@concors/protocol";
import { api } from "@/auth/api";
import { deliveredTo, resumeSessionCompletions } from "./session-completions";

vi.mock("@/auth/api", () => ({
  api: { teamSessionCompletion: vi.fn(), teamActionProgress: vi.fn() },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("restores a watch, waits for its exact result, and retries without a duplicate after success", async () => {
  vi.useFakeTimers();
  const watch = {
    id: crypto.randomUUID(),
    daemonId: crypto.randomUUID(),
    project: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
    machine: "local",
  };
  const key = "concors:team-completion:owner:" + watch.id;
  const storage = new Map([[key, JSON.stringify(watch)]]);
  vi.stubGlobal("localStorage", {
    get length() {
      return storage.size;
    },
    key: (i: number) => [...storage.keys()][i],
    getItem: (k: string) => storage.get(k),
    removeItem: (k: string) => storage.delete(k),
  });
  vi.stubGlobal("window", new EventTarget());
  const daemon = {
    state: { status: "ready", daemon: { capabilities: [QUEUED_COMPLETION_CAPABILITY] } },
    workspace: { machineId: watch.daemonId },
    agents: [{ id: watch.sessionId, status: "working", turnId: "turn", pending: [] }],
    onAgent: vi.fn(() => () => undefined),
    requestAgent: vi.fn().mockResolvedValue({ outcome: { status: "ok" } }),
  };
  const send = vi.mocked(api.teamSessionCompletion);
  send.mockRejectedValueOnce(new Error("server unavailable")).mockResolvedValue({ id: watch.id });
  const signIn = () =>
    resumeSessionCompletions("owner", "local", daemon as unknown as DaemonConnection);
  let stop = signIn();
  try {
    await vi.advanceTimersByTimeAsync(2500);
    expect(daemon.requestAgent).toHaveBeenCalledWith(
      { kind: "queue-completion", sessionId: watch.sessionId, id: watch.id },
      expect.any(String),
    );
    expect(send).not.toHaveBeenCalled();
    // The channel hears once what the chat is doing, not on every check.
    expect(api.teamActionProgress).toHaveBeenCalledExactlyOnceWith(watch.id, {
      machine: "local",
      project: watch.project,
      sessionId: watch.sessionId,
      state: "working",
      activity: "thinking",
    });
    daemon.requestAgent.mockResolvedValue({
      outcome: { status: "ok", queuedCompletion: { status: "done", result: "Audit complete." } },
    });
    await vi.advanceTimersByTimeAsync(2500);
    expect(send).toHaveBeenCalledOnce();
    expect(storage.has(key)).toBe(true);
    stop();
    stop = signIn();
    await vi.advanceTimersByTimeAsync(10000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(watch.id, {
      machine: watch.machine,
      project: watch.project,
      sessionId: watch.sessionId,
      status: "done",
      result: "Audit complete.",
    });
    expect(storage.has(key)).toBe(false);
  } finally {
    stop();
  }
});

it("knows of an instruction another window handed over", () => {
  const watch = {
    id: crypto.randomUUID(),
    daemonId: crypto.randomUUID(),
    project: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
    machine: "local",
  };
  const storage = new Map([
    ["concors:team-completion:other-owner:" + watch.id, JSON.stringify(watch)],
  ]);
  vi.stubGlobal("localStorage", {
    get length() {
      return storage.size;
    },
    key: (i: number) => [...storage.keys()][i],
    getItem: (k: string) => storage.get(k),
  });
  expect(deliveredTo("other-owner", "local")).toEqual([
    { id: watch.id, sessionId: watch.sessionId },
  ]);
  expect(deliveredTo("other-owner", "elsewhere")).toEqual([]);
});
