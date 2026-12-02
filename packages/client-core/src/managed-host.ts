import { ApiError, type ApiClient, type Machine, type SharedMachine } from "@concors/api-client";
import {
  DaemonConnection,
  describeDaemonEndpoint,
  type WebSocketFactory,
} from "@concors/daemon-client";
import type { ClientInfo } from "@concors/protocol";
import { ConnectionAccessError } from "./connection.ts";
import { machineAvailability, machineHost, preferredConnection, type Host } from "./hosts.ts";
import type { MachineCredentialStore } from "./machine-credential-store.ts";

export function managedHost(machine: Machine, now = Date.now(), saved?: Host): Host {
  if (machineAvailability(machine, now) !== "connectable")
    throw new ConnectionAccessError(`This machine is ${machineAvailability(machine, now)}.`);
  return machineHost(machine, saved);
}

/**
 * A machine someone shared with this person: reached at the address the control plane lists for
 * it, with this person's own machine token, which carries only their grants.
 */
export function sharedManagedHost(entry: SharedMachine, saved?: Host): Host {
  if (entry.machine.status !== "running" || !entry.machine.hostname)
    throw new ConnectionAccessError("This machine is offline.");
  return machineHost(entry.machine, saved);
}

export interface ManagedConnectionOptions {
  scope: string;
  credentials: MachineCredentialStore;
  signal: AbortSignal;
  savedHost?: Host;
  saveHost?(host: Host): Promise<void>;
  webSocketFactory?: WebSocketFactory;
}

export async function createManagedConnection(
  api: Pick<ApiClient, "getMe" | "getMachine" | "mintMachineToken" | "listSharedWithMe">,
  machineId: string,
  client: ClientInfo,
  options: ManagedConnectionOptions,
): Promise<DaemonConnection> {
  const credential = options.credentials.begin(options.scope, machineId);
  const clear = () => {
    void credential.clear().catch(() => undefined);
  };
  if (options.signal.aborted) throw new Error("Connection cancelled");
  options.signal.addEventListener("abort", clear, { once: true });
  try {
    // Only a machine's owner can read it; anyone it was shared with finds it in their shares.
    const [me, machine] = await Promise.all([
      api.getMe(),
      api.getMachine(machineId).catch((cause: unknown) => {
        if (cause instanceof ApiError && [403, 404].includes(cause.status)) return null;
        throw cause;
      }),
    ]);
    if (options.signal.aborted) throw new Error("Connection cancelled");
    let host: Host;
    if (machine) {
      if (machine.id !== machineId || machine.organizationId !== me.session.activeOrganizationId)
        throw new ConnectionAccessError(
          "This machine is not available in your active organization.",
        );
      host = managedHost(machine, Date.now(), options.savedHost);
    } else {
      const shared = (await api.listSharedWithMe()).find((entry) => entry.machine.id === machineId);
      if (options.signal.aborted) throw new Error("Connection cancelled");
      if (!shared) throw new ConnectionAccessError("Access revoked");
      host = sharedManagedHost(shared, options.savedHost);
    }
    const direct = preferredConnection(host);
    if (!direct || direct.kind !== "direct")
      throw new ConnectionAccessError("No managed connection is available.");
    await options.saveHost?.(host);
    if (options.signal.aborted) throw new Error("Connection cancelled");
    const { token } = await api.mintMachineToken(machineId);
    if (options.signal.aborted) throw new Error("Connection cancelled");
    try {
      await credential.save(token);
    } catch {
      throw new ConnectionAccessError("Could not save machine access securely. Retry connection.");
    }
    if (options.signal.aborted) throw new Error("Connection cancelled");
    return new DaemonConnection({
      endpoint: describeDaemonEndpoint(direct.url, host.label),
      client,
      protocols: [`concors.bearer.${token}`],
      ...(options.webSocketFactory ? { webSocketFactory: options.webSocketFactory } : {}),
    });
  } catch (cause) {
    options.signal.removeEventListener("abort", clear);
    await credential.clear().catch(() => undefined);
    if (cause instanceof ApiError && [403, 404].includes(cause.status))
      throw new ConnectionAccessError("Access revoked");
    throw cause;
  }
}
