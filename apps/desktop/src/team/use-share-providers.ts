import { useRef, useState, useEffect } from "react";
import type { DaemonConnection } from "@concors/daemon-client";
import type { AgentProviderId } from "@concors/protocol";
import type { Fleet } from "@/machines/fleet-context";

export function useProviders(fleet: Fleet | null) {
  const cache = useRef(
    new WeakMap<DaemonConnection, { epoch: string; agents: AgentProviderId[]; checked: number }>(),
  );
  const [catalog, setCatalog] = useState(
    () => new Map<DaemonConnection, { epoch: string; agents: AgentProviderId[] }>(),
  );
  useEffect(() => {
    if (!fleet) return;
    for (const source of fleet.sources) {
      const c = source.connection.transport;
      if (!source.canEdit || source.indexed || c?.state.status !== "ready" || !c.workspace)
        continue;
      const epoch = c.workspace.epoch;
      const old = cache.current.get(c);
      if (old?.epoch === epoch && Date.now() - old.checked < 60000) continue;
      const entry = { epoch, agents: old?.epoch === epoch ? old.agents : [], checked: Date.now() };
      cache.current.set(c, entry);
      void c
        .requestProvider({ kind: "list" }, crypto.randomUUID())
        .then(({ outcome }) => {
          if (cache.current.get(c) !== entry || c.workspace?.epoch !== epoch) return;
          entry.agents =
            outcome.status === "error"
              ? []
              : outcome.providers
                  .filter((p) => p.enabled && p.installed && !p.subscription)
                  .map((p) => p.id);
          setCatalog((previous) => new Map(previous).set(c, entry));
        })
        .catch(() => {
          cache.current.delete(c);
        });
    }
  }, [fleet]);
  return catalog;
}
