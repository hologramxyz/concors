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

/** How long a picked folder may take to be set up before the in-app dialog takes over. */
export const SETUP_LIMIT_MS = 20_000;

/**
 * Resolves once setup `id` is done. Rejects with its progress text when it ends otherwise, and
 * with the dialog's own message when it takes longer than `limit` or the connection drops.
 */
export function projectSetupDone(
  connection: DaemonConnection,
  id: string,
  limit = SETUP_LIMIT_MS,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let ended = false;
    const end = (error?: Error, projectId = id) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      // The listeners also run at once, before both are assigned.
      queueMicrotask(() => {
        stopSetups();
        stopState();
      });
      if (error) reject(error);
      else resolve(projectId);
    };
    const timer = setTimeout(() => end(new Error("Could not start project setup")), limit);
    const stopState = connection.subscribe((state) => {
      if (state.status !== "ready") end(new Error("Could not start project setup"));
    });
    // A connection already gone by now would not report a change.
    if (connection.state.status !== "ready") end(new Error("Could not start project setup"));
    const stopSetups = connection.subscribeProjectSetups((setups) => {
      const setup = setups.find((item) => item.id === id);
      if (!setup || setup.status === "working") return;
      if (setup.status === "done") end(undefined, setup.projectId);
      else end(new Error(setup.progress.trim() || "Could not start project setup"));
    });
  });
}
