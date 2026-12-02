import {
  ApiError,
  type ConnectCommand,
  type CreateMachineInput,
  type Machine,
  type MachineCatalog,
} from "@concors/api-client";
import { useCallback, useEffect } from "react";

import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";

import { apiCache, useApiResource } from "@/data/api-resource";

import { isSettling } from "./format.ts";

/** How often the list is re-read while a machine is still being set up or torn down. */
export const SETTLING_POLL_MS = 15_000;
const RESOURCE_POLL_MS = 30_000;

export interface MachinesState {
  readonly machines: readonly Machine[] | null;
  readonly catalog: MachineCatalog | null;
  /** Set when loading failed; the last known list stays visible. */
  readonly error: string | null;
  readonly loading: boolean;
  reload(): void;
  /** Re-reads the machine list only (not the catalog); stable across renders. */
  refreshMachines(): void;
  create(input: Omit<CreateMachineInput, "organizationId">): Promise<Machine>;
  /** Adds the person's own server; resolves to the command that connects it. */
  addServer(name: string): Promise<ConnectCommand>;
  /** A new setup command for an own server still waiting to connect; the old one stops working. */
  connectCommand(id: string): Promise<ConnectCommand>;
  /**
   * Stops the renewals; the machine keeps running until its paid month ends. The person's own
   * server is removed at once instead.
   */
  cancel(id: string): Promise<void>;
  /** Undoes `cancel` while the month is still running. */
  resume(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  setIcon(id: string, icon: string | null): Promise<void>;
  /** Installs the machine's pending daemon update now, restarting its agents. */
  updateDaemon(id: string): Promise<void>;
}

/**
 * Machines of one organization plus the catalog to create more. Polls current resource usage while visible,
 * more often during provisioning or deletion. Failed refreshes keep retrying.
 */
export function useMachines(
  organizationId: string | undefined,
  /** The regions, sizes and prices machines are bought from; a client that sells none skips it. */
  { catalog: withCatalog = true }: { catalog?: boolean } = {},
): MachinesState {
  const scope = organizationId === undefined ? {} : { organizationId };
  const list = useMachineList(organizationId);
  const catalog = useApiResource("machine-catalog", () => api.getMachineCatalog(), {
    staleTime: 300_000,
    enabled: withCatalog,
  });
  const machines = list.data;
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible")
        void list.resource.load(machines?.some(isSettling) ? SETTLING_POLL_MS : RESOURCE_POLL_MS);
    };
    const timer = setInterval(
      refresh,
      machines?.some(isSettling) ? SETTLING_POLL_MS : RESOURCE_POLL_MS,
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [machines, list.resource]);

  const replace = useCallback(
    (machine: Machine) => {
      list.resource.set((current) =>
        (current ?? [])
          .map((candidate) => (candidate.id === machine.id ? machine : candidate))
          .filter((candidate) => candidate.status !== "deleted"),
      );
    },
    [list.resource],
  );

  // On the resource, which is stable, so callers' timers are not reset by every render.
  const refreshMachines = useCallback(
    () => void list.resource.load(SETTLING_POLL_MS, true),
    [list.resource],
  );

  return {
    refreshMachines,
    machines,
    catalog: catalog.data,
    error: list.error || catalog.error ? describeMachinesError(list.error ?? catalog.error) : null,
    loading: list.pending || catalog.pending || (machines === null && !list.error),
    reload: () => {
      void list.refresh();
      void catalog.refresh();
    },
    create: async (input) => {
      const machine = await api.createMachine({ ...input, ...scope });
      list.resource.set((current) => [
        machine,
        ...(current ?? []).filter((item) => item.id !== machine.id),
      ]);
      return machine;
    },
    addServer: async (name) => {
      const connect = await api.createExternalMachine({ name, ...scope });
      list.resource.set((current) => [
        connect.machine,
        ...(current ?? []).filter((item) => item.id !== connect.machine.id),
      ]);
      return connect;
    },
    connectCommand: async (id) => {
      const connect = await api.renewConnectCommand(id);
      replace(connect.machine);
      return connect;
    },
    cancel: async (id) => replace(await api.cancelMachine(id)),
    resume: async (id) => replace(await api.resumeMachine(id)),
    rename: async (id, name) => replace(await api.renameMachine(id, name)),
    setIcon: async (id, icon) => replace(await api.updateMachineIcon(id, icon)),
    updateDaemon: async (id) => {
      await api.updateMachineDaemon(id);
      // Accepted means installing. Showing it now also switches to the faster polling that
      // notices when the new version is up and the update is gone.
      list.resource.set((current) =>
        (current ?? []).map((machine) =>
          machine.id === id && machine.daemonUpdate
            ? { ...machine, daemonUpdate: { ...machine.daemonUpdate, installing: true } }
            : machine,
        ),
      );
    },
  };
}

/** Human message for a failed machine call; `describeAuthError` already covers network and 5xx. */
export function describeMachinesError(cause: unknown): string {
  if (cause instanceof ApiError && cause.status === 402) {
    return `${cause.message}. Check your payment method and try again.`;
  }
  if (cause instanceof ApiError && cause.status < 500) return cause.message;
  return describeAuthError(cause);
}

const machineListKey = (organizationId: string | undefined) => `machines:${organizationId ?? ""}`;
const listMachines = (organizationId: string | undefined) => () =>
  api.listMachines(organizationId === undefined ? {} : { organizationId });

/** Shared by the Machines page and switcher, including successful mutations. */
export function useMachineList(organizationId: string | undefined, enabled = true) {
  return useApiResource(machineListKey(organizationId), listMachines(organizationId), {
    enabled,
    staleTime: SETTLING_POLL_MS,
  });
}

/** The same list outside React, e.g. to restore the last machine at startup. */
export function machineListResource(organizationId: string | undefined) {
  return apiCache().resource(machineListKey(organizationId), listMachines(organizationId));
}

/** Machines other people shared with the signed-in person (see docs/sharing.md). */
const sharedMachineListKey = "shared-machines";
const listSharedMachines = () => api.listSharedWithMe();

export function useSharedMachines(enabled = true) {
  return useApiResource(sharedMachineListKey, listSharedMachines, {
    enabled,
    staleTime: SETTLING_POLL_MS,
  });
}

export function sharedMachineListResource() {
  return apiCache().resource(sharedMachineListKey, listSharedMachines);
}
