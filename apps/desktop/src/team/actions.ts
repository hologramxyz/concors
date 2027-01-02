import { useSyncExternalStore } from "react";
import { ApiError, type TeamAction } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { describeAuthError } from "@/auth/auth-state";
import { resumeReports, type Delivery } from "./reports";
import { runPersonalAction, type Approval } from "./machine";

/** How a bot's request went on this machine, as this app saw it. The result stays here. */
export type Outcome = (
  | { status: "running" }
  | { status: "done"; result: string }
  | { status: "failed"; error: string; retryable: boolean }
) & { delivery?: Delivery };

const outcomes = new Map<string, Outcome>();
const queues = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();
const settle = (id: string, outcome: Outcome | null) => {
  if (outcome) outcomes.set(id, outcome);
  else outcomes.delete(id);
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export function useOutcome(id: string) {
  return useSyncExternalStore(subscribe, () => outcomes.get(id));
}

/** A restored report has the final state but no local workspace details. */
export function resumeActions(user: string) {
  return resumeReports(user, (id, status, delivery) => {
    const prior = outcomes.get(id);
    const outcome: Outcome =
      prior?.status === status
        ? prior
        : status === "done"
          ? { status, result: "" }
          : { status, error: "", retryable: false };
    settle(id, { ...outcome, delivery });
  });
}

export function needsConfirmation(action: TeamAction, now = Date.now()) {
  const at = Date.parse(action.createdAt ?? "");
  return action.operation.kind === "merge_pr" || !Number.isFinite(at) || now - at >= 15 * 60_000;
}

/** Whether this app can run the request: it was sent from this machine, for one of its projects. */
export function runsHere(
  action: TeamAction,
  machine: string,
  workspace: WorkspaceSnapshot | null,
  connection: DaemonConnection | null,
): connection is DaemonConnection {
  return (
    action.status === "pending" &&
    action.machine === machine &&
    !!connection &&
    connection.state.status === "ready" &&
    (action.operation.kind === "concors_control"
      ? workspace?.machineId === action.project
      : !!workspace?.projects.some((p) => p.id === action.project))
  );
}

/**
 * Runs a bot's request once in this app, serialized per workspace so multiple requests from one
 * turn do not race on the project's version. Another of the person's apps on the same machine may
 * claim it first; the server lets only one, and the other simply leaves it.
 */
export function runOnce(
  action: TeamAction,
  machine: string,
  connection: DaemonConnection,
  then: () => unknown,
  approval?: Approval,
) {
  const priorOutcome = outcomes.get(action.id);
  if (action.status !== "pending") return;
  // A temporary failure before claim can be retried explicitly. Never replay a claimed operation,
  // even when the request reporting its result failed and the room still has an old snapshot.
  if (priorOutcome && !(approval && priorOutcome.status === "failed" && priorOutcome.retryable))
    return;
  let claimed = false;
  settle(action.id, { status: "running" });
  const finish = (outcome: Outcome | null) => {
    const delivery = outcomes.get(action.id)?.delivery;
    settle(action.id, outcome && delivery ? { ...outcome, delivery } : outcome);
  };
  const key = `${machine}:${action.project}`;
  const prior = queues.get(key) ?? Promise.resolve();
  const next = prior.then(() =>
    runPersonalAction(action, machine, connection, approval, () => {
      claimed = true;
    })
      .then((result) => finish({ status: "done", result }))
      .catch((error: unknown) => {
        const refused = !claimed && error instanceof ApiError && error.status === 409;
        // The server is told only that it failed. The reason is the app's own wording of what
        // went wrong, so a failed run can be diagnosed; it carries none of the request's text.
        if (!refused)
          console.warn(
            `Bot request ${action.id} (${action.operation.kind}) failed:`,
            describeAuthError(error),
          );
        finish(
          refused
            ? null
            : { status: "failed", error: describeAuthError(error), retryable: !claimed },
        );
      })
      .finally(() => {
        if (queues.get(key) === next) queues.delete(key);
        void then();
      }),
  );
  queues.set(key, next);
}
