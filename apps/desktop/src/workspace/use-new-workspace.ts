import { useEffect, useRef, useState } from "react";
import type { DaemonConnection } from "@concors/daemon-client";

type OnCreated = (projectId: string) => void;
export function useNewWorkspace(connection: DaemonConnection | null, onCreated?: OnCreated) {
  const active = useRef<{
    connection: DaemonConnection;
    id: string;
    done: OnCreated | undefined;
  } | null>(null);
  const [busy, setBusy] = useState<DaemonConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    return connection?.subscribeProjectSetups((setups) => {
      if (active.current?.connection !== connection) return;
      const setup = setups.find((item) => item.id === active.current?.id);
      if (!setup || setup.status === "working") return;
      const { done } = active.current;
      active.current = null;
      setBusy(null);
      if (setup.status !== "done") setError(setup.progress);
      else done?.(setup.projectId ?? setup.id);
    });
  }, [connection]);
  const start = (done = onCreated) => {
    if (
      !connection?.workspace ||
      connection.state.status !== "ready" ||
      active.current?.connection === connection
    )
      return;
    if (!connection.state.daemon.capabilities?.includes("folder-workspaces")) {
      setError("Update this machine to create folder projects.");
      return;
    }
    const id = crypto.randomUUID();
    active.current = { connection, id, done };
    setBusy(connection);
    setError(null);
    void connection
      .requestProject(
        { kind: "workspace", epoch: connection.workspace.epoch, id },
        crypto.randomUUID(),
      )
      .then(({ outcome }) => {
        if (outcome.status === "error") throw new Error(outcome.message);
      })
      .catch((cause: unknown) => {
        if (active.current?.id !== id) return;
        active.current = null;
        setBusy(null);
        setError(cause instanceof Error ? cause.message : "Could not start a project.");
      });
  };
  return {
    start: () => start(),
    startWith: start,
    busy: !!busy && busy === connection,
    error,
    dismiss: () => setError(null),
  };
}
