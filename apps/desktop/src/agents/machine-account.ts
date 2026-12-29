import { useEffect, useState } from "react";
import type { DaemonConnection } from "@concors/daemon-client";
import { subscriptionEngine, type AgentAccount, type ProviderStatus } from "@concors/protocol";
import { signsInThroughConcors } from "./account-name";
import { accountChanges, requestAccount } from "./account-requests";

// Chat credentials follow the machine's assignment. Account reads, in contrast,
// look at the exact provider ID, including the base CLI's own sign-in.
export function machineAccount(providers: ProviderStatus[], id: string) {
  const provider = providers.find((p) => p.id === id);
  if (!provider) return;
  const engine = subscriptionEngine(provider);
  if (!engine) return provider;
  return (
    providers.find((p) => p.active && p.subscription && subscriptionEngine(p) === engine) ??
    providers.find((p) => p.id === engine && !p.subscription && p.active !== false)
  );
}

export function localSignIns(providers: ProviderStatus[]) {
  return providers.filter(
    (p) =>
      !p.subscription &&
      p.installed &&
      p.enabled &&
      signsInThroughConcors(p.engine, p.id) &&
      machineAccount(providers, p.id) === p,
  );
}

// A catalogue poll must not spawn another CLI every few seconds. Only recheck
// when the target, its connection or its sign-in changes.
export function useMachineAccount(connection: DaemonConnection | null, id: string | undefined) {
  const [result, setResult] = useState<{
    connection: DaemonConnection;
    id: string;
    account: AgentAccount | null;
  }>();
  const ready =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes("agent-accounts");
  useEffect(() => {
    if (!connection || !ready || !id) return;
    let current = true;
    const update = (account: AgentAccount | null) => {
      if (current) setResult({ connection, id, account });
    };
    const refresh = () => {
      void requestAccount(connection, id, { type: "read" }).then(update, () => update(null));
    };
    refresh();
    accountChanges.addEventListener("change", refresh);
    return () => {
      current = false;
      accountChanges.removeEventListener("change", refresh);
    };
  }, [connection, ready, id]);
  if (!ready || !id) return null;
  return result?.connection === connection && result?.id === id ? result?.account : undefined;
}
