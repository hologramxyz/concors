import type { DaemonConnection } from "@concors/daemon-client";

/**
 * Asks the machine to set up a workspace: what the Open folder and Clone repository dialogs send
 * on Open, and what a folder picked in the system's folder window sends. Rejects with the
 * machine's message when it refuses.
 */
export async function startProject(
  connection: DaemonConnection,
  setup: {
    epoch: string;
    id: string;
    mode: "open" | "clone";
    directory: string;
    repository: string;
  },
): Promise<void> {
  const result = await connection.requestProject({ kind: "start", ...setup }, crypto.randomUUID());
  if (result.outcome.status === "error") throw new Error(result.outcome.message);
}

/** Resolves once setup `id` is done; rejects with its progress text when it ends otherwise. */
export function projectSetupDone(connection: DaemonConnection, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let ended = false;
    const stop = connection.subscribeProjectSetups((setups) => {
      const setup = setups.find((item) => item.id === id);
      if (!setup || setup.status === "working" || ended) return;
      ended = true;
      // The listener also runs at once, before `stop` is assigned.
      queueMicrotask(() => stop());
      if (setup.status === "done") resolve();
      else reject(new Error(setup.progress.trim() || "Could not start project setup"));
    });
  });
}
