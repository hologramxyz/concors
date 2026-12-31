import { describe, expect, it, vi } from "vitest";
import type { DaemonConnection } from "@concors/daemon-client";
import type { ProjectSetup } from "@concors/protocol";
import { projectSetupDone, SETUP_LIMIT_MS } from "./start-project";

const setup = (status: ProjectSetup["status"], progress = ""): ProjectSetup => ({
  id: "s1",
  mode: "open",
  name: "app",
  directory: "/Users/sam/app",
  repository: "",
  status,
  progress,
});

/** A connection whose setup list is pushed by hand, as the machine would. */
function fakeConnection(initial: ProjectSetup[]) {
  const listeners = new Set<(setups: ProjectSetup[]) => void>();
  const states = new Set<(state: { status: string }) => void>();
  const unsubscribe = vi.fn();
  const connection = {
    state: { status: "ready" },
    subscribe: (listener: (state: { status: string }) => void) => {
      states.add(listener);
      return () => states.delete(listener);
    },
    subscribeProjectSetups: (listener: (setups: ProjectSetup[]) => void) => {
      listeners.add(listener);
      listener(initial);
      return () => {
        unsubscribe();
        listeners.delete(listener);
      };
    },
  } as unknown as DaemonConnection;
  return {
    connection,
    push: (s: ProjectSetup[]) => listeners.forEach((l) => l(s)),
    drop: () => {
      (connection as unknown as { state: { status: string } }).state = { status: "disconnected" };
      states.forEach((l) => l({ status: "disconnected" }));
    },
    unsubscribe,
  };
}

describe("projectSetupDone", () => {
  it("resolves once the setup is done, and stops listening", async () => {
    const { connection, push, unsubscribe } = fakeConnection([setup("working")]);
    const done = projectSetupDone(connection, "s1");
    push([{ ...setup("done"), projectId: "existing" }]);
    await expect(done).resolves.toBe("existing");
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("rejects with the setup's last progress when it fails", async () => {
    const { connection } = fakeConnection([setup("failed", "Permission denied\n")]);
    await expect(projectSetupDone(connection, "s1")).rejects.toThrow("Permission denied");
  });

  it("gives up after the limit, with the dialog's own message", async () => {
    vi.useFakeTimers();
    try {
      const { connection, unsubscribe } = fakeConnection([setup("working")]);
      const done = projectSetupDone(connection, "s1");
      const settled = expect(done).rejects.toThrow("Could not start project setup");
      await vi.advanceTimersByTimeAsync(SETUP_LIMIT_MS - 1);
      await vi.advanceTimersByTimeAsync(1);
      await settled;
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(SETUP_LIMIT_MS).toBe(20_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives up when the connection drops", async () => {
    const { connection, drop } = fakeConnection([setup("working")]);
    const done = projectSetupDone(connection, "s1");
    drop();
    await expect(done).rejects.toThrow("Could not start project setup");
  });

  it("gives up at once when the connection is already gone", async () => {
    const { connection, drop } = fakeConnection([setup("working")]);
    drop();
    await expect(projectSetupDone(connection, "s1")).rejects.toThrow(
      "Could not start project setup",
    );
  });
});
