import type { DmCard, Machine, SharedMachine } from "@concors/api-client";
import { apiCache } from "@/data/api-resource";
import { api } from "@/auth/api";
import { machineListResource } from "@/machines/use-machines";

/**
 * Opening a session card's chat: at once when it is on the machine this window is connected to;
 * on a teammate's machine shared with you, through "Shared with you"'s own way in; on another of
 * your machines, by switching to it. The machine still decides: a chat you may not open never
 * shows up.
 */
export function openCardTarget(
  card: Extract<DmCard, { access: "open" }>,
  options: {
    selectedMachineId: string;
    organizationId: string | undefined;
    openAgent: (sessionId: string) => void;
    openShared: (entry: SharedMachine, projectId: string, sessionId: string) => void;
    openOwn: (machine: Machine, projectId: string, sessionId: string) => void;
    onError: (message: string) => void;
  },
): void {
  if (card.machineId === options.selectedMachineId) return options.openAgent(card.sessionId);
  void (async () => {
    const shared = apiCache().resource("shared-machines", () => api.listSharedWithMe());
    await shared.load(30_000).catch(() => undefined);
    const entry = shared.getSnapshot().data?.find((item) => item.machine.id === card.machineId);
    if (entry) return options.openShared(entry, card.projectId, card.sessionId);
    const mine = machineListResource(options.organizationId);
    await mine.load(30_000).catch(() => undefined);
    const own = mine.getSnapshot().data?.find((machine) => machine.id === card.machineId);
    if (own) return options.openOwn(own, card.projectId, card.sessionId);
    options.onError("That chat is on a machine you cannot reach from here.");
  })();
}
