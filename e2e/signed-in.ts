import { test as base, expect, type Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { skipSetup } from "./support/setup.ts";

// Specs share isolated daemons. Clear previous projects as well as live PTYs so a failed
// test cannot leave agent panes in the next test's sidebar, and forget the agent provider and
// settings remembered for new chats so each spec's first chat opens in Codex. Agents still at work
// or waiting are stopped (the daemon runs only eight at once), old chats deleted, schedules and
// webhooks removed, and Supervisor's conversation cleared, so a whole run in one go starts every
// test as a lone one does.
export const test = base.extend({
  page: async ({ page }, use) => {
    for (const port of [7429, 7430]) {
      const forgotten = await fetch(`http://127.0.0.1:${port}/e2e/forget-agent-defaults`, {
        method: "POST",
      });
      expect(forgotten.ok).toBe(true);
      const connection = new DaemonConnection({
        endpoint: describeDaemonEndpoint(`ws://127.0.0.1:${port}/ws`),
        client: { kind: "test", name: "workspace cleanup", version: "0.0.0" },
      });
      const unsubscribe = connection.subscribeWorkspace(() => undefined);
      try {
        await connection.connect();
        await expect.poll(() => connection.workspace).not.toBeNull();
        await stopAgents(connection);
        await clearSchedules(connection);
        await clearSupervisor(connection);
        const result = await connection.requestTerminal({ kind: "list" }, crypto.randomUUID());
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        for (const session of result.outcome.sessions) {
          if (session.status !== "running" && session.status !== "starting") continue;
          const stopped = await connection.requestTerminal(
            { kind: "stop", sessionId: session.id },
            crypto.randomUUID(),
          );
          expect(stopped.outcome.status).toBe("ok");
        }
        const workspace = connection.workspace;
        if (!workspace) throw new Error("Workspace disconnected during cleanup");
        for (const project of workspace.projects) {
          const removed = await connection.executeWorkspace({
            type: "workspace.command",
            commandId: crypto.randomUUID(),
            epoch: workspace.epoch,
            operation: {
              kind: "project.remove",
              projectId: project.id,
              expectedVersion: project.version,
            },
          });
          expect(removed.outcome.status).toBe("accepted");
        }
        await deleteOldChats(connection);
      } finally {
        unsubscribe();
        connection.disconnect();
      }
    }
    await use(page);
  },
});
export { expect };

const ACTIVE = ["starting", "working", "needs_input"];

/** Stops every agent still at work or waiting on someone, and waits until none is. */
async function stopAgents(connection: DaemonConnection) {
  const active = () =>
    connection.agents.filter((agent) => agent.turnId && ACTIVE.includes(agent.status));
  for (const agent of active()) {
    const stopped = await connection.requestAgent(
      { kind: "interrupt", sessionId: agent.id, turnId: agent.turnId ?? "" },
      crypto.randomUUID(),
    );
    // A turn that ended meanwhile has nothing left to stop.
    if (stopped.outcome.status === "error" && active().some((item) => item.id === agent.id))
      throw new Error(`Could not stop ${agent.name}: ${stopped.outcome.message}`);
  }
  await expect
    .poll(() => active().map((agent) => `${agent.name}: ${agent.status}`), { timeout: 15_000 })
    .toEqual([]);
}

/** Removes every schedule and webhook an earlier test made. */
async function clearSchedules(connection: DaemonConnection) {
  const schedules = await connection.requestSchedule({ kind: "list" }, crypto.randomUUID());
  if (schedules.outcome.status === "error") throw new Error(schedules.outcome.message);
  for (const schedule of schedules.outcome.schedules) {
    const removed = await connection.requestSchedule(
      { kind: "delete", id: schedule.id, expectedRevision: schedule.revision },
      crypto.randomUUID(),
    );
    expect(removed.outcome.status).toBe("ok");
  }
  const triggers = await connection.requestTrigger({ kind: "list" }, crypto.randomUUID());
  if (triggers.outcome.status === "error") throw new Error(triggers.outcome.message);
  for (const trigger of triggers.outcome.triggers) {
    const removed = await connection.requestTrigger(
      { kind: "delete", id: trigger.id, expectedRevision: trigger.revision },
      crypto.randomUUID(),
    );
    expect(removed.outcome.status).toBe("ok");
  }
}

const KEPT_CHATS = 20;

/**
 * Deletes all but the newest chats earlier tests left, which no pane shows once their workspaces
 * are gone, so a whole run never nears the machine's chat limit and its "Close to the chat limit"
 * notice. The newest stay for a spec that seeds chats once for all its tests (resources.spec.ts);
 * Supervisor's own conversations stay too, and a chat something still keeps is left as it is.
 */
async function deleteOldChats(connection: DaemonConnection) {
  const old = connection.agents
    .filter((agent) => !agent.supervisor)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(KEPT_CHATS);
  for (const agent of old)
    await connection.requestAgent({ kind: "delete", sessionId: agent.id }, crypto.randomUUID());
}

/**
 * Starts Supervisor's conversation afresh (its /clear), when an earlier test talked to it, so no
 * test finds another's history there.
 */
async function clearSupervisor(connection: DaemonConnection) {
  const pane = connection.workspace?.supervisor?.tabs
    .flatMap((tab) => tab.nodes)
    .find((node) => node.kind === "pane" && node.sessionId);
  const sessionId = pane?.kind === "pane" ? pane.sessionId : null;
  const agent = sessionId ? connection.agents.find((item) => item.id === sessionId) : undefined;
  if (!agent?.turnId || !agent.controls?.commands.some((command) => command.name === "clear"))
    return;
  const cleared = await connection.requestAgent(
    { kind: "send", sessionId: agent.id, text: "/clear" },
    crypto.randomUUID(),
  );
  if (cleared.outcome.status === "error") throw new Error(cleared.outcome.message);
}

const TOKEN_KEY = "concors.auth.session-token.v1";

interface FakeSubscription {
  id: string;
  engine: "claude" | "codex";
  nickname: string;
  accountNickname: string | null;
  accountLabel: string | null;
  createdAt: string;
  updatedAt: string;
}
/**
 * The control plane's subscription library for one signed-in person. Pass the same one to two
 * pages to play two computers signed in to the same account.
 */
export class SubscriptionLibrary {
  readonly rows: FakeSubscription[] = [];
  readonly removed = new Set<string>();
  /** The library as the API lists it. */
  get active() {
    return this.rows.filter((row) => !this.removed.has(row.id));
  }
  save(id: string, body: Partial<FakeSubscription>): FakeSubscription | null {
    if (this.removed.has(id)) return null;
    const now = new Date().toISOString();
    const existing = this.rows.find((row) => row.id === id);
    const fields = Object.fromEntries(
      (["nickname", "accountNickname", "accountLabel"] as const).flatMap((key) =>
        body[key] === undefined ? [] : [[key, body[key]]],
      ),
    );
    if (existing) {
      Object.assign(existing, fields, { updatedAt: now });
      return existing;
    }
    const row: FakeSubscription = {
      id,
      engine: body.engine ?? "claude",
      nickname: body.nickname ?? "Account",
      accountNickname: null,
      accountLabel: null,
      ...fields,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.push(row);
    return row;
  }
}

async function subscriptionsApi(
  library: SubscriptionLibrary,
  method: string,
  path: string,
  body: unknown,
): Promise<{ status: number; json?: unknown }> {
  const id = decodeURIComponent(path.split("/")[4] ?? "");
  if (method === "GET") return { status: 200, json: { subscriptions: library.active } };
  if (method === "POST" && id === "import") {
    for (const row of (body as { subscriptions: Partial<FakeSubscription>[] }).subscriptions)
      if (row.id && !library.rows.some((existing) => existing.id === row.id))
        library.save(row.id, row);
    return { status: 200, json: { subscriptions: library.active } };
  }
  if (method === "PUT") {
    const saved = library.save(id, body as Partial<FakeSubscription>);
    return saved
      ? { status: 200, json: { subscription: saved } }
      : { status: 404, json: { statusCode: 404, error: "Not Found", message: "Removed" } };
  }
  if (method === "DELETE" && library.active.some((row) => row.id === id)) {
    library.removed.add(id);
    return { status: 204 };
  }
  return { status: 404, json: { statusCode: 404, error: "Not Found", message: "Not found" } };
}

/**
 * The app renders nothing but the sign-in screen until the control plane confirms a session. Specs
 * that are about the workspace, not about auth, call this before `goto`: it preloads a saved token
 * and answers the API as an already-signed-in user, at the network layer. `auth.spec.ts` covers the
 * sign-in gate itself.
 */
export async function signedIn(
  page: Page,
  name = "E2E User",
  subscriptions = new SubscriptionLibrary(),
  /** Leave first-run setup to open, for the specs that test it. */
  options: { freshSetup?: boolean; supervisorLanding?: boolean } = {},
): Promise<void> {
  if (!options.freshSetup) await skipSetup(page);
  // Workspace-focused specs explicitly open the supported workspace deep link.
  if (!options.supervisorLanding && !options.freshSetup)
    await page.addInitScript(() => {
      if (window === window.top && location.pathname === "/") {
        const url = new URL(location.href);
        url.searchParams.set("view", "workspaces");
        history.replaceState(null, "", url);
      }
    });
  await page.addInitScript(
    ([key, token]: [string, string]) => {
      // Mobile's sandboxed renderer has no storage access and must never receive account tokens.
      if (window === window.top) localStorage.setItem(key, token);
    },
    [TOKEN_KEY, "e2e-session-token"] as [string, string],
  );
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const origin = request.headers()["origin"] ?? "*";
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/api/v1/subscriptions")) {
      const result = await subscriptionsApi(
        subscriptions,
        request.method(),
        path,
        request.postDataJSON(),
      );
      return route.fulfill({
        status: result.status,
        headers,
        ...(result.json === undefined ? {} : { json: result.json }),
      });
    }
    const body =
      path === "/api/v1/me"
        ? {
            user: {
              id: "e2e-user",
              name,
              email: "e2e@example.com",
              emailVerified: true,
              image: null,
              createdAt: "2026-09-07T00:00:00.000Z",
              updatedAt: "2026-09-07T00:00:00.000Z",
            },
            session: {
              id: "e2e-session",
              expiresAt: "2036-01-01T00:00:00.000Z",
              activeOrganizationId: "e2e-org",
            },
          }
        : path === "/api/v1/organizations"
          ? {
              organizations: [
                {
                  id: "e2e-org",
                  name: "e2e",
                  slug: "e2e",
                  logo: null,
                  isPersonal: true,
                  role: "owner",
                  createdAt: "2026-09-07T00:00:00.000Z",
                },
              ],
            }
          : // A team with no direct messages, for specs that give the person a team.
            path === "/api/v1/dms"
            ? { conversations: [], removed: [], cursor: 0 }
            : { success: true };
    await route.fulfill({
      status: 200,
      headers,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
}
