import { useLayoutEffect, useSyncExternalStore } from "react";
import { SUPERVISOR_LOOK_CAPABILITY, type WorkspaceSnapshot } from "@concors/protocol";

/** What the Supervisor is called until the person names it. */
export const SUPERVISOR_NAME = "Supervisor";

/**
 * The Supervisor's saved name and look, as the machine's daemon keeps them on the workspace
 * (`supervisorName`, `supervisorAppearance`). Look only: nothing here changes what it is told or
 * allowed to do. The app's shell publishes its workspace's (`usePublishSupervisorIdentity`), so
 * every place the Supervisor appears follows a save from anywhere.
 */
export type SupervisorIdentitySource = Pick<
  WorkspaceSnapshot,
  "supervisorName" | "supervisorAppearance"
> | null;

let current: { name: string | undefined; appearance: unknown } = {
  name: undefined,
  appearance: undefined,
};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Publishes the shown workspace's Supervisor name and look, before the frame is painted. */
export function usePublishSupervisorIdentity(workspace: SupervisorIdentitySource | undefined) {
  const name = workspace?.supervisorName;
  const appearance = workspace?.supervisorAppearance;
  // The saved look, by its content: a new workspace revision brings a new object for the same look.
  const key = appearance ? JSON.stringify(appearance) : "";
  useLayoutEffect(() => {
    if (
      current.name === name &&
      (current.appearance ? JSON.stringify(current.appearance) : "") === key
    )
      return;
    current = { name, appearance };
    for (const listener of listeners) listener();
    // `appearance` is read through `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key]);
}

/** The Supervisor's name: the one the person saved, else "Supervisor". */
export function useSupervisorName(): string {
  return useSyncExternalStore(subscribe, () => current.name) ?? SUPERVISOR_NAME;
}

/** The Supervisor's saved look as the workspace keeps it, unchecked; the character package checks it. */
export function useSupervisorAppearance(): unknown {
  // The same look when rendered to markup, as the timeline's tests do.
  const get = () => current.appearance;
  return useSyncExternalStore(subscribe, get, get);
}

/** Whether this machine's daemon keeps the Supervisor's name and look, so they can be changed. */
export function canSaveSupervisorLook(
  connection: {
    state: { status: string; daemon?: { capabilities?: readonly string[] | undefined } };
  } | null,
) {
  return (
    connection?.state.status === "ready" &&
    !!connection.state.daemon?.capabilities?.includes(SUPERVISOR_LOOK_CAPABILITY)
  );
}
