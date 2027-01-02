import type { Machine } from "../../packages/api-client/src/index.ts";
import type { MachineProcess } from "../../packages/protocol/src/index.ts";
import type { Page } from "@playwright/test";

/** Real second daemon, discovered and authorized through a mocked control plane. */
export async function managedHost(
  page: Page,
  includeUnavailable = false,
  workspaceSnapshotDelayMs = 0,
) {
  let overrides: Partial<Machine> = {};
  let tokens = 0;
  let processes: MachineProcess[] | undefined;
  let losing: string | undefined;
  let lost = 0;
  let reconnect: Promise<void> | undefined;
  let rewrite: ((message: Record<string, unknown>) => unknown) | undefined;
  let availability: "connectable" | "offline" | "provisioning" = "connectable";
  let name = "Second machine";
  let twin = false;
  let reachable = true;
  let attempts = 0;
  await page.route("**/api/v1/machines**", async (route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const token = new URL(request.url()).pathname.endsWith("/token");
    const machine = {
      id: "second-machine",
      organizationId: "e2e-org",
      createdByUserId: "e2e-user",
      name,
      region: "US-EAST-VA",
      size: "small",
      serviceName: null,
      orderId: null,
      status: availability === "provisioning" ? "provisioning" : "running",
      ovhState: null,
      lastError: null,
      ipv4: null,
      ipv6: null,
      sshUser: "ubuntu",
      accessReadyAt: null,
      reinstallTaskId: null,
      monthlyPrice: null,
      paidUntil: null,
      cancelledAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      deletedAt: null,
      hostname: availability === "provisioning" ? null : "second.example",
      agentSeenAt: new Date(
        availability === "offline" ? Date.now() - 120_000 : Date.now(),
      ).toISOString(),
      agentVersion: "0.2.0",
      ...overrides,
    };
    await route.fulfill({
      status: token ? 201 : 200,
      headers,
      json: token
        ? { token: `test-token-${++tokens}` }
        : new URL(request.url()).pathname.endsWith("/second-machine")
          ? { machine }
          : {
              machines: [
                machine,
                ...(twin ? [{ ...machine, id: "third-machine", name: "Third machine" }] : []),
                ...(includeUnavailable
                  ? [
                      {
                        ...machine,
                        id: "provisioning",
                        name: "Provisioning machine",
                        status: "provisioning" as const,
                        hostname: null,
                      },
                      {
                        ...machine,
                        id: "offline",
                        name: "Offline machine",
                        agentSeenAt: new Date(Date.now() - 120_000).toISOString(),
                      },
                    ]
                  : []),
              ],
            },
    });
  });
  const sockets = new Set<{ close(): Promise<void> | void }>();
  await page.routeWebSocket("wss://second.example/ws", (client) => {
    attempts++;
    if (!reachable) return client.close({ code: 1011, reason: "Unavailable" });
    const server = new WebSocket("ws://127.0.0.1:7430/ws");
    sockets.add(client);
    const pending: (string | Buffer)[] = [];
    client.onMessage((message) => {
      if (processes) {
        const request = JSON.parse(String(message));
        if (request.type === "resource.request" && request.operation.kind === "processes") {
          client.send(
            JSON.stringify({
              type: "resource.result",
              requestId: request.requestId,
              outcome: {
                status: "processes",
                snapshot: { sampledAt: Date.now(), processes, warnings: [] },
              },
            }),
          );
          return;
        }
      }
      if (server.readyState === WebSocket.OPEN) server.send(message);
      else pending.push(message);
    });
    server.addEventListener("open", () => {
      for (const message of pending) server.send(message);
    });
    server.addEventListener("message", (event) => {
      const message = String(event.data);
      const parsed = JSON.parse(message) as { type?: string };
      if (parsed.type === "workspace.snapshot" && reconnect)
        void reconnect.then(() => client.send(message));
      else if (parsed.type === "workspace.snapshot" && workspaceSnapshotDelayMs)
        setTimeout(() => client.send(message), workspaceSnapshotDelayMs);
      else if (parsed.type === losing) lost++;
      else client.send(rewrite ? JSON.stringify(rewrite(parsed)) : message);
    });
    server.addEventListener("close", () => client.close());
    client.onClose(() => server.close());
  });
  return {
    tokenCount: () => tokens,
    setMachine: (fields: Partial<Machine>) => {
      overrides = fields;
    },
    /** Drops every open socket to the machine, as a network change does. */
    dropSockets: async (resume?: Promise<void>) => {
      reconnect = resume;
      for (const socket of sockets) await socket.close();
      sockets.clear();
    },
    /** Takes the machine away, refusing every new socket, or brings it back. */
    setReachable: async (value: boolean) => {
      reachable = value;
      if (value) return;
      for (const socket of sockets) await socket.close();
      sockets.clear();
    },
    attemptCount: () => attempts,
    /** Loses the machine's replies of one kind on the way to the app, on a socket that stays up. */
    lose: (type: string | undefined) => {
      losing = type;
    },
    lostCount: () => lost,
    /** Changes what the machine says on its way to the app. */
    rewrite: (change: (message: Record<string, unknown>) => unknown) => {
      rewrite = change;
    },
    /** Lists the machine as offline (its heartbeat has stopped), still being set up, or running. */
    /** Renames the machine, and optionally lists a second one that is online beside it. */
    setListing: (value: { name?: string; twin?: boolean }) => {
      name = value.name ?? name;
      twin = value.twin ?? twin;
    },
    setAvailability: (value: "connectable" | "offline" | "provisioning") => {
      availability = value;
    },
    setProcesses: (items: MachineProcess[]) => {
      processes = items;
    },
  };
}
