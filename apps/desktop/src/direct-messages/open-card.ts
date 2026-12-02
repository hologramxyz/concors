import { useCallback, useEffect, useRef } from "react";
import type { DmCard } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import { apiCache } from "@/data/api-resource";
import { api } from "@/auth/api";
import { machineListResource } from "@/machines/use-machines";
import { loadHosts, machineHost, type Host } from "@/workspace/machines";

/**
 * Opening a session card's chat: at once when it is on the machine this window is connected to;
 * otherwise after switching to that machine (yours, or one shared with you), once its chat shows
 * up there. The machine still decides: a chat you may not open never shows up.
 */
export function useOpenCard({
  selectedMachineId,
  organizationId,
  hostScope,
  transport,
  openAgent,
  selectMachine,
  onError,
}: {
  selectedMachineId: string;
  organizationId: string | undefined;
  hostScope: string;
  transport: DaemonConnection | null | undefined;
  openAgent: (sessionId: string) => void;
  selectMachine: (host: Host) => void;
  onError: (message: string) => void;
}) {
  const pending = useRef<{ machineId: string; sessionId: string } | null>(null);
  useEffect(() => {
    const target = pending.current;
    if (!target || target.machineId !== selectedMachineId || !transport) return;
    const attempt = () => {
      if (pending.current !== target) return;
      if (!transport.agents.some((agent) => agent.id === target.sessionId)) return;
      pending.current = null;
      openAgent(target.sessionId);
    };
    attempt();
    const unsubscribe = transport.onAgent(attempt);
    const giveUp = setTimeout(() => {
      if (pending.current === target) pending.current = null;
    }, 30_000);
    return () => {
      unsubscribe();
      clearTimeout(giveUp);
    };
  }, [selectedMachineId, transport, openAgent]);
  return useCallback(
    (card: Extract<DmCard, { access: "open" }>) => {
      if (card.machineId === selectedMachineId) return openAgent(card.sessionId);
      void (async () => {
        const mine = machineListResource(organizationId);
        await mine.load(30_000).catch(() => undefined);
        const own = mine.getSnapshot().data?.find((machine) => machine.id === card.machineId);
        const shared = own
          ? undefined
          : (
              await apiCache()
                .resource("shared-machines", () => api.listSharedWithMe())
                .load(30_000)
                .then(() =>
                  apiCache()
                    .resource("shared-machines", () => api.listSharedWithMe())
                    .getSnapshot(),
                )
                .catch(() => null)
            )?.data?.find((entry) => entry.machine.id === card.machineId)?.machine;
        const machine = own ?? shared;
        if (!machine) {
          onError("That chat is on a machine you cannot reach from here.");
          return;
        }
        pending.current = { machineId: card.machineId, sessionId: card.sessionId };
        selectMachine(
          machineHost(
            machine,
            loadHosts(hostScope).find((host) => host.machineId === machine.id),
          ),
        );
      })();
    },
    [selectedMachineId, organizationId, hostScope, openAgent, selectMachine, onError],
  );
}
