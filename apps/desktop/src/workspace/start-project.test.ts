import { describe, expect, it, vi } from "vitest";
import type { DaemonConnection } from "@concors/daemon-client";
import type { ProjectSetup } from "@concors/protocol";
import { projectSetupDone } from "./start-project";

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
  const unsubscribe = vi.fn();
  const connection = {
    subscribeProjectSetups: (listener: (setups: ProjectSetup[]) => void) => {
      listeners.add(listener);
      listener(initial);
      return () => {
        unsubscribe();
        listeners.delete(listener);
      };
    },
  } as unknown as DaemonConnection;
  return { connection, push: (s: ProjectSetup[]) => listeners.forEach((l) => l(s)), unsubscribe };
}

describe("projectSetupDone", () => {
  it("resolves once the setup is done, and stops listening", async () => {
    const { connection, push, unsubscribe } = fakeConnection([setup("working")]);
    const done = projectSetupDone(connection, "s1");
    push([setup("done")]);
    await expect(done).resolves.toBeUndefined();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("rejects with the setup's last progress when it fails", async () => {
    const { connection } = fakeConnection([setup("failed", "Permission denied\n")]);
    await expect(projectSetupDone(connection, "s1")).rejects.toThrow("Permission denied");
  });
});
