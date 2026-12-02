import type { DmCard, Machine, SharedMachine } from "@concors/api-client";
import { apiCache } from "@/data/api-resource";
import { api } from "@/auth/api";
import { machineListResource } from "@/machines/use-machines";

/** A card whose chat this person may open. */
export type OpenDmCard = Extract<DmCard, { access: "open" }>;

/**
 * Where a card's chat runs, as seen from this window: on the machine it is connected to; on a
 * teammate's machine shared with this person; on another of their own machines; still being
 * looked up (a list has not arrived); or nowhere this person can reach.
 */
export type CardPlace =
  | { kind: "here" }
  | { kind: "shared"; entry: SharedMachine }
  | { kind: "own"; machine: Machine }
  | { kind: "loading" }
  | { kind: "unreachable" };

/**
 * Pure, so the decision is tested without a network. A machine shared with this person wins over
 * one of their own of the same id (which cannot both be true), as `openCardTarget` always looked.
 */
export function cardPlace(
  card: Pick<OpenDmCard, "machineId">,
  selectedMachineId: string,
  shared: readonly SharedMachine[] | undefined,
  mine: readonly Machine[] | undefined,
): CardPlace {
  if (card.machineId === selectedMachineId) return { kind: "here" };
  const entry = shared?.find((item) => item.machine.id === card.machineId);
  if (entry) return { kind: "shared", entry };
  const machine = mine?.find((item) => item.id === card.machineId);
  if (machine) return { kind: "own", machine };
  return shared === undefined || mine === undefined ? { kind: "loading" } : { kind: "unreachable" };
}

/**
 * Opening a session card's chat in the workspace: at once when it is on the machine this window
 * is connected to; on a teammate's machine shared with you, through "Shared with you"'s own way
 * in; on another of your machines, by switching to it. The machine still decides: a chat you may
 * not open never shows up.
 */
export function openCardTarget(
  card: OpenDmCard,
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
    const sharedList = shared.getSnapshot().data ?? [];
    const first = cardPlace(card, options.selectedMachineId, sharedList, undefined);
    if (first.kind === "shared")
      return options.openShared(first.entry, card.projectId, card.sessionId);
    const mine = machineListResource(options.organizationId);
    await mine.load(30_000).catch(() => undefined);
    const place = cardPlace(
      card,
      options.selectedMachineId,
      sharedList,
      mine.getSnapshot().data ?? [],
    );
    if (place.kind === "own") return options.openOwn(place.machine, card.projectId, card.sessionId);
    options.onError("That chat is on a machine you cannot reach from here.");
  })();
}
