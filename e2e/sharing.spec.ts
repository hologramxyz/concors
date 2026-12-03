import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { createRequire } from "node:module";
import type { WebSocket as WsSocket } from "ws";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import type {
  AccessGrant,
  AgentOperation,
  WorkspaceOperation,
} from "../packages/protocol/src/index.ts";
import { createDaemonServer, type DaemonServer } from "../packages/daemon/src/server.ts";
import { loadDaemonConfig } from "../packages/daemon/src/config.ts";
import { TestAgentProvider } from "../packages/daemon/src/agents/testing/provider.ts";
import { TestAccountBackend } from "../packages/daemon/src/agents/testing/account.ts";
import {
  encodeIdentity,
  IDENTITY_HEADER,
  type Identity,
} from "../packages/daemon/src/access/identity.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { FakeDirectMessages } from "./support/direct-messages.ts";

// The daemon's own WebSocket client, which can send the headers the managed gateway would.
const NodeSocket = createRequire(new URL("../packages/daemon/package.json", import.meta.url))(
  "ws",
) as typeof WsSocket;

/*
 * Three people on one cloud machine: Tong owns it, Dashk may watch the shared workspace, Simone
 * may steer it. Each browser's socket to the machine is routed to a real daemon with that
 * person's identity, as the managed gateway hands it over after checking their machine token.
 */

const SECRET = "e2e-host-secret";
const HOST = "team.example";
const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-team-shots";
let daemon: DaemonServer;
let daemonUrl = "";
let directory = "";

test.beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), "concors-sharing-"));
  daemon = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "warn" }, {}), {
    workspacePath: join(directory, "workspace.sqlite"),
    internalToken: SECRET,
    accountBackendFactory: (info) => new TestAccountBackend(info),
    agentProviderFactory: (cwd, handler, provider, tools) => {
      const agent = new TestAgentProvider(handler, provider, tools);
      agent.cwd = cwd;
      return agent;
    },
  });
  // The app's own origin is the only browser origin a daemon lets in.
  daemon.app.addHook("onRequest", async (request) => {
    if (request.headers.origin) request.headers.origin = "http://localhost:1420";
  });
  daemonUrl = (await daemon.listen()).replace("http", "ws") + "/ws";
  await mkdir(SHOTS, { recursive: true });
});

test.afterEach(async () => {
  await daemon?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

const TONG: Identity = {
  person: { id: "u-tong", name: "Tong", owner: true },
  owner: true,
  grants: [],
};
const guest = (id: string, name: string, grants: AccessGrant[]): Identity => ({
  person: { id, name },
  owner: false,
  grants,
});

const MACHINE = {
  id: "team-machine",
  organizationId: "e2e-org",
  createdByUserId: "e2e-user",
  name: "Team machine",
  region: "US-EAST-VA",
  size: "small",
  serviceName: null,
  orderId: null,
  status: "running",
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
  hostname: HOST,
  agentSeenAt: new Date().toISOString(),
  agentVersion: "0.2.0",
};

/**
 * The team's direct messages, so the sidebar shows what a teammate really sees there (without
 * them, the signed-in mock answered the list with nothing a client could read).
 */
const DMS = new FakeDirectMessages(
  [
    { id: "u-tong", name: "Tong" },
    { id: "u-dashk", name: "Dashk" },
  ],
  () => true,
);
{
  const crew = {
    id: crypto.randomUUID(),
    title: "Launch crew",
    createdByUserId: "u-tong",
    members: [
      { userId: "u-tong", name: "Tong" },
      { userId: "u-dashk", name: "Dashk" },
    ].map((who) => ({ id: crypto.randomUUID(), kind: "person" as const, image: null, ...who })),
    messages: [],
    version: 0,
    reads: new Map<string, number>(),
    createdAt: new Date().toISOString(),
  };
  DMS.conversations.push(crew);
  DMS.post(
    crew,
    { kind: "person", userId: "u-tong", name: "Tong", image: null },
    "The launch workspace is shared with you.",
  );
}

/** One person's browser: signed in, the control plane mocked, the machine reached as them. */
async function person(browser: Browser, identity: Identity, projectId: string, hasTeam = true) {
  const context = await browser.newContext({ viewport: { width: 1360, height: 850 } });
  const page = await context.newPage();
  await signedIn(page, identity.person.name);
  const owner = identity.owner;
  const team = {
    id: "team",
    name: "Hologram",
    slug: "hologram",
    logo: null,
    isPersonal: false,
    role: owner ? "owner" : "member",
    createdAt: "2026-12-01T00:00:00.000Z",
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (await DMS.handle(route, identity.person)) return;
    const path = new URL(request.url()).pathname;
    const reply = (json: unknown, status = 200) => route.fulfill({ status, headers, json });
    if (path === "/api/v1/machines/team-machine/token")
      return reply({ token: "machine-token", expiresAt: new Date(Date.now() + 600_000) }, 201);
    if (path === "/api/v1/machines") return reply({ machines: owner ? [MACHINE] : [] });
    if (path === "/api/v1/machines/team-machine") return reply({ machine: MACHINE });
    if (path === "/api/v1/shares")
      return reply({
        machines: owner
          ? []
          : [
              {
                machine: {
                  id: MACHINE.id,
                  name: MACHINE.name,
                  icon: null,
                  hostname: HOST,
                  connection: "direct",
                  status: "running",
                  organizationId: "team",
                },
                owner: { userId: "u-tong", name: "Tong" },
                grants: identity.grants,
              },
            ],
      });
    if (path === "/api/v1/organizations" && request.method() === "POST") {
      hasTeam = true;
      return reply({ organization: team }, 201);
    }
    if (path === "/api/v1/organizations")
      return reply({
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
          ...(hasTeam ? [team] : []),
        ],
      });
    if (path === "/api/v1/organizations/team/members")
      return reply({
        members: [
          ["u-tong", "Tong", "owner"],
          ["u-dashk", "Dashk", "member"],
          ["u-simone", "Simone", "member"],
        ].map(([userId, name, role]) => ({
          id: `m-${userId}`,
          userId,
          role,
          name,
          email: `${String(name).toLowerCase()}@hologram.test`,
          image: null,
          createdAt: "2026-12-01T00:00:00.000Z",
        })),
      });
    if (path === "/api/v1/machines/team-machine/shares")
      return reply({
        shares: [
          ["u-dashk", "Dashk", "watch"],
          ["u-simone", "Simone", "steer"],
        ].map(([userId, name, role]) => ({
          id: `share-${userId}`,
          organizationId: "team",
          machineId: MACHINE.id,
          resource: { kind: "workspace", projectId, sessionId: null, path: null },
          grantee: {
            kind: "user",
            userId,
            name,
            email: `${String(name).toLowerCase()}@hologram.test`,
            image: null,
          },
          role,
          createdBy: { userId: "u-tong", name: "Tong" },
          createdAt: "2026-12-02T00:00:00.000Z",
          updatedAt: "2026-12-02T00:00:00.000Z",
        })),
      });
    if (path === "/api/v1/invitations") return reply({ invitations: [] });
    return route.fallback();
  });
  await page.routeWebSocket(`wss://${HOST}/ws`, (client) => {
    const server = new NodeSocket(daemonUrl, {
      headers: { authorization: `Bearer ${SECRET}`, [IDENTITY_HEADER]: encodeIdentity(identity) },
    });
    const pending: string[] = [];
    client.onMessage((message) => {
      if (server.readyState === NodeSocket.OPEN) server.send(String(message));
      else pending.push(String(message));
    });
    server.on("open", () => {
      for (const message of pending.splice(0)) server.send(message);
    });
    server.on("message", (data) => client.send(String(data)));
    server.on("close", () => client.close());
    client.onClose(() => server.close());
  });
  await page.goto("/");
  const switcher = page.getByRole("button", { name: "Switch machine", exact: true });
  await switcher.click();
  await page.getByRole("menuitem", { name: /^Team machine/ }).click();
  await expect(switcher).toContainText("Team machine");
  return { page, context };
}

async function owner() {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(daemonUrl),
    client: { kind: "test", name: "sharing setup", version: "0.0.0" },
    webSocketFactory: (url, protocols) =>
      new NodeSocket(url, protocols, {
        headers: { authorization: `Bearer ${SECRET}`, [IDENTITY_HEADER]: encodeIdentity(TONG) },
      }) as never,
  });
  connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  await expect.poll(() => connection.workspace).not.toBeNull();
  return connection;
}

async function chatIn(connection: DaemonConnection, projectId: string, name: string) {
  const tabId = crypto.randomUUID(),
    paneId = crypto.randomUUID();
  const workspace = () => {
    if (!connection.workspace) throw new Error("Workspace disconnected");
    return connection.workspace;
  };
  const version = workspace().projects.find((p) => p.id === projectId)?.version ?? 0;
  const command = (operation: WorkspaceOperation) =>
    connection.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: workspace().epoch,
      operation,
    });
  await command({
    kind: "tab.create",
    projectId,
    tabId,
    paneId,
    expectedVersion: version,
    name,
    profile: "chat",
  });
  const act = (operation: AgentOperation) =>
    connection.requestAgent(operation, crypto.randomUUID());
  const started = await act({
    kind: "start",
    epoch: workspace().epoch,
    projectId,
    tabId,
    paneId,
    expectedVersion: version + 1,
  });
  if (started.outcome.status !== "ok") throw new Error("Could not start a chat");
  const id = started.outcome.conversation.agent.id;
  await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("idle");
  await act({ kind: "send", sessionId: id, text: name });
  await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("done");
  return id;
}

/** Simone connects her own ChatGPT account on the machine (what `personSignedIn` looks for). */
async function connectAccount(personId: string) {
  const home = join(
    directory,
    "accounts",
    "codex",
    `person-${createHash("sha256").update(personId).digest("hex").slice(0, 32)}`,
  );
  await mkdir(home, { recursive: true });
  await writeFile(join(home, "auth.json"), "{}");
}

async function openChat(page: Page, name: string) {
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  await sidebar.getByText(name, { exact: true }).first().click();
  await expect(page.getByRole("log", { name: "Chat timeline" }).first()).toBeVisible();
}

test("creating a first team in Share lets the owner invite without reloading", async ({
  browser,
  page: _cleanup,
}) => {
  const tong = await owner();
  const projectId = crypto.randomUUID();
  await tong.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: tong.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId, name: "First team project", directory },
  });
  await chatIn(tong, projectId, "First team chat");
  const { page, context } = await person(browser, TONG, projectId, false);
  try {
    await openChat(page, "First team chat");
    const openShare = async () => {
      // The workspace's own Share, in the header since sharing split into workspace and chat.
      await page.getByRole("button", { name: "Share First team project" }).click();
    };
    await openShare();
    const dialog = page.getByRole("dialog", { name: "Share First team project" });
    await dialog.getByRole("textbox", { name: "Team name" }).fill("Hologram");
    await dialog.getByRole("button", { name: "Make team" }).click();
    await expect(dialog.getByRole("textbox", { name: "Email" })).toBeVisible();
    await dialog.press("Escape");
    await openShare();
    await expect(dialog.getByRole("textbox", { name: "Email" })).toBeVisible();
  } finally {
    await context.close();
    tong.disconnect();
  }
});

/** The screen as it is, light and then dark (the default); the fade between them is waited out. */
async function shots(page: Page, name: string) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
}

test("a Watcher and a Steerer see only what is shared, and act only as their role allows", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(120_000);
  const tong = await owner();
  const projectId = crypto.randomUUID();
  await tong.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: tong.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId, name: "Concors site", directory },
  });
  await chatIn(tong, projectId, "Pricing page fix");
  const secret = await chatIn(tong, projectId, "Salary notes");
  const hidden = await tong.requestAgent(
    { kind: "privacy", sessionId: secret, onlyMe: true },
    crypto.randomUUID(),
  );
  expect(hidden.outcome.status).toBe("ok");
  await connectAccount("u-simone");

  const dashk = await person(
    browser,
    guest("u-dashk", "Dashk", [{ p: projectId, r: "watch" }]),
    projectId,
  );
  const simone = await person(
    browser,
    guest("u-simone", "Simone", [{ p: projectId, r: "steer" }]),
    projectId,
  );
  const owners = await person(browser, TONG, projectId);

  // Supervisor, schedules, webhooks and the machine's processes are Tong's; Dashk sees no way in.
  const dashkSidebar = dashk.page.getByRole("navigation", { name: "Primary" });
  await expect(dashkSidebar.getByText("Pricing page fix")).toBeVisible();
  for (const name of ["Supervisor", "Schedules", "Webhooks"])
    await expect(dashkSidebar.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(dashkSidebar.getByRole("button", { name: /Overview/ })).toBeVisible();
  // Previews come from Tong's processes: Dashk's Artifacts settles on its empty state and stays.
  await expect(
    dashkSidebar.getByText("No previews from your chats, and nothing pinned."),
  ).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await dashk.page.waitForTimeout(1_000);
    await expect(dashkSidebar.getByText("Discovering previews…")).toHaveCount(0);
  }
  // Only Tong adds workspaces to his machine: Dashk has no "+" (the machine refuses him anyway).
  await expect(dashkSidebar.getByRole("button", { name: "Open workspace menu" })).toHaveCount(0);
  await expect(
    owners.page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: "Open workspace menu" }),
  ).toBeVisible();
  await dashkSidebar.getByRole("button", { name: "Search", exact: true }).click();
  const search = dashk.page.getByRole("dialog", { name: "Search", exact: true });
  await search.getByRole("combobox").fill("Go to");
  await expect(search.getByText("Go to Overview")).toBeVisible();
  for (const name of ["Supervisor", "Schedules", "Webhooks", "Resources"])
    await expect(search.getByText(`Go to ${name}`)).toHaveCount(0);
  await dashk.page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);
  await expect(dashk.page.getByText("Pick a workspace or chat from the sidebar")).toBeVisible();
  await shots(dashk.page, "0-watcher-sidebar");

  // Dashk watches: the shared chat, no composer, no Share, and never Tong's Only me chat.
  await openChat(dashk.page, "Pricing page fix");
  await expect(dashk.page.getByText("You can watch this chat.", { exact: false })).toBeVisible();
  await expect(dashk.page.getByRole("textbox", { name: /message/i })).toHaveCount(0);
  await expect(dashk.page.getByText("Salary notes")).toHaveCount(0);
  await expect(dashk.page.getByRole("button", { name: /^Share/ })).toHaveCount(0);
  await dashk.page.screenshot({ path: join(SHOTS, "1-watcher.png") });

  // Simone steers: she sends on her own login. Commands need an Admin to approve, so in place of
  // the buttons she reads whom it waits on, and the approval names only Tong.
  await openChat(simone.page, "Pricing page fix");
  await expect(simone.page.getByText("Salary notes")).toHaveCount(0);
  const composer = simone.page.getByRole("textbox").last();
  await composer.fill("approve command");
  await composer.press("Enter");
  const approval = simone.page.locator("[data-pending-input]");
  await expect(approval).toBeVisible();
  await expect(approval).toContainText("Needs approval from Tong");
  await expect(approval).not.toContainText("Tong or you");
  await expect(approval.locator("[data-pending-waiting]")).toHaveText(
    "Waiting on an Admin to allow this command.",
  );
  await expect(approval.getByRole("button")).toHaveCount(0);
  await simone.page.screenshot({ path: join(SHOTS, "2-steerer-approval.png") });
  await shots(simone.page, "2-steerer-command");

  // Dashk sees the same approval but cannot answer it.
  const dashkApproval = dashk.page.locator("[data-pending-input]");
  await expect(dashkApproval).toContainText("Needs approval from Tong");
  await expect(dashkApproval.getByRole("button", { name: "Allow once" })).toBeDisabled();

  // Tong may allow it: he sees the buttons, and Simone sees who allowed it.
  // Overview holds his Supervisor; Schedules are his.
  for (const name of [/^Overview/, /^Schedules$/])
    await expect(
      owners.page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name }),
    ).toBeVisible();
  await openChat(owners.page, "Pricing page fix");
  const ownersApproval = owners.page.locator("[data-pending-input]");
  await expect(
    ownersApproval.getByRole("button", { name: "Allow once", exact: true }),
  ).toBeEnabled();
  await expect(ownersApproval.locator("[data-pending-waiting]")).toHaveCount(0);
  await shots(owners.page, "2-admin-command");
  await ownersApproval.getByRole("button", { name: "Allow once", exact: true }).click();
  await expect(simone.page.getByText("Allowed once by Tong")).toBeVisible();

  // An ordinary step, such as a plan, Simone approves herself.
  await expect(composer).toBeEnabled();
  await composer.fill("primitive-plan");
  await composer.press("Enter");
  await approval.getByRole("button", { name: "Approve plan" }).click();
  await expect(approval).toHaveCount(0);

  // Tong sees who wrote it and who allowed it, and his own Only me chat.
  await expect(owners.page.getByText("Allowed once by you")).toBeVisible();
  await expect(
    owners.page.locator(".mobile-user-bubble").filter({ hasText: "approve command" }),
  ).toContainText("Simone");
  await expect(
    owners.page.getByRole("navigation", { name: "Primary" }).getByText("Salary notes"),
  ).toBeVisible();
  await owners.page.screenshot({ path: join(SHOTS, "3-owner-authors.png") });

  // In a phone-wide window the workspace's Share keeps its icon, clear of the breadcrumb.
  await owners.page.setViewportSize({ width: 375, height: 812 });
  const share = owners.page.getByRole("button", { name: "Share Concors site", exact: true });
  const crumb = owners.page.getByRole("button", { name: "Concors site workspace page" });
  await expect(share).toBeVisible();
  await expect
    .poll(async () => {
      const [a, b] = [await crumb.boundingBox(), await share.boundingBox()];
      return !!a && !!b && a.x + a.width <= b.x;
    })
    .toBe(true);
  await owners.page.setViewportSize({ width: 1360, height: 850 });

  // Tong shares: who has access, the team, then the chat's watch link and Only me.
  // The chat's own Share is in its pane header; the workspace header shares the workspace.
  await owners.page.getByRole("button", { name: /Share Pricing page fix$/ }).click();
  const dialog = owners.page.getByRole("dialog");
  await expect(dialog).toContainText("Share Pricing page fix");
  await expect(dialog.getByRole("textbox", { name: "Email" })).toHaveAttribute(
    "placeholder",
    "Add people by email",
  );
  const withAccess = dialog.getByRole("list", { name: "People with access" });
  await expect(withAccess.getByRole("listitem").first()).toContainText("Tong (you)");
  await expect(withAccess.getByRole("listitem").first()).toContainText("Owner");
  await expect(withAccess).toContainText("Dashk, through Concors site");
  await expect(withAccess).toContainText("Simone, through Concors site");
  await expect(dialog.getByRole("list", { name: "General access" })).toContainText(
    "Everyone at Hologram",
  );
  await expect(dialog).not.toContainText("will see");
  await expect(dialog.getByRole("switch", { name: "Only me" })).not.toBeChecked();
  await expect(dialog).toContainText("Hide it from everyone else.");
  // This control plane does not answer for watch links: the row says so in plain words.
  const watchLink = dialog.getByRole("region", { name: "Watch link" });
  await expect(watchLink).toContainText("Not available right now.");
  await expect(watchLink.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(watchLink.getByRole("switch", { name: "Watch link" })).toBeDisabled();
  await expect(dialog).not.toContainText("Unexpected response");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await shots(owners.page, "4-share-dialog");
  await dialog.getByRole("button", { name: "Role" }).first().click();
  // Each role says what it allows: Steer that commands and secret files need an Admin.
  await expect(owners.page.getByText("Commands and secret files need an Admin")).toBeVisible();
  await owners.page.waitForTimeout(400);
  await owners.page.screenshot({ path: join(SHOTS, "5-share-roles.png") });
  await shots(owners.page, "5-share-roles");
  await owners.page.keyboard.press("Escape");
  // On a phone-wide window every row still fits: names, pickers and switches, nothing cut off.
  await owners.page.setViewportSize({ width: 375, height: 812 });
  await expect(dialog.getByRole("switch", { name: "Only me" })).toBeInViewport();
  for (const row of await dialog.getByRole("listitem").all())
    expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
  await shots(owners.page, "5-share-phone");
  await owners.page.setViewportSize({ width: 1360, height: 850 });

  tong.disconnect();
  for (const each of [dashk, simone, owners]) await each.context.close();
});

test("a teammate's Overview shows only the chats shared with them", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(120_000);
  const tong = await owner();
  const projectId = crypto.randomUUID(),
    privateId = crypto.randomUUID();
  const add = async (id: string, name: string, path: string) => {
    await mkdir(path, { recursive: true });
    const added = await tong.executeWorkspace({
      type: "workspace.command",
      commandId: crypto.randomUUID(),
      epoch: tong.workspace?.epoch ?? "",
      operation: { kind: "project.add", projectId: id, name, directory: path },
    });
    expect(added.outcome.status).toBe("accepted");
    await expect.poll(() => tong.workspace?.projects.some((p) => p.id === id)).toBe(true);
  };
  await add(projectId, "Concors site", join(directory, "overview-site"));
  await add(privateId, "Hiring", join(directory, "overview-hiring"));
  await chatIn(tong, projectId, "Launch plan");
  const changelog = await chatIn(tong, projectId, "Changelog page");
  const asked = await tong.requestAgent(
    { kind: "send", sessionId: changelog, text: "approve command" },
    crypto.randomUUID(),
  );
  expect(asked.outcome.status).toBe("ok");
  await expect.poll(() => tong.agents.find((a) => a.id === changelog)?.status).toBe("needs_input");
  const secret = await chatIn(tong, projectId, "Payroll notes");
  const hidden = await tong.requestAgent(
    { kind: "privacy", sessionId: secret, onlyMe: true },
    crypto.randomUUID(),
  );
  expect(hidden.outcome.status).toBe("ok");
  await chatIn(tong, privateId, "Offer letters");

  const dashk = await person(
    browser,
    guest("u-dashk", "Dashk", [{ p: projectId, r: "watch" }]),
    projectId,
  );
  const simone = await person(
    browser,
    guest("u-simone", "Simone", [{ p: projectId, r: "steer" }]),
    projectId,
  );
  const owners = await person(browser, TONG, projectId);
  const openOverview = async (page: Page) => {
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: /^Overview/ })
      .click();
    const overview = page.getByTestId("overview-page");
    await expect(overview).toBeVisible();
    return overview;
  };

  // Dashk watches Concors site: its shared chats only, never Tong's Only me chat or Hiring.
  const theirs = await openOverview(dashk.page);
  const cards = theirs.locator("[data-overview-card]");
  await expect(theirs.getByRole("region", { name: "Done" })).toBeVisible();
  await expect(cards).toHaveCount(2);
  for (const name of ["Payroll notes", "Offer letters"])
    await expect(theirs.getByText(name, { exact: true })).toHaveCount(0);
  // A Watcher cannot answer the approval: it waits on Tong, under Working, with nothing to press,
  // and Dashk's Overview counts nothing. The Supervisor is Tong's alone.
  await expect(theirs.getByRole("region", { name: "Needs you" })).toHaveCount(0);
  const waiting = theirs
    .getByRole("region", { name: "Working" })
    .locator("[data-overview-waiting]");
  await expect(waiting).toContainText("Changelog page");
  await expect(waiting).toContainText("Waiting on Tong to allow");
  await expect(waiting.getByRole("button", { name: /Allow once|Decline/ })).toHaveCount(0);
  await expect(
    dashk.page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: /need you/ }),
  ).toHaveCount(0);
  await expect(dashk.page.getByTestId("supervisor-panel")).toHaveCount(0);
  await expect(dashk.page.getByRole("button", { name: "Ask Supervisor" })).toHaveCount(0);
  // Whose chat each card is: Tong's. Nothing waits on the Supervisor's records, which are his.
  await expect(waiting.getByLabel("Tong's chat")).toBeVisible();
  await expect(theirs.getByText("Loading Overview")).toHaveCount(0);
  const folder = process.env["CONCORS_OVERVIEW_SHOTS"];
  if (folder)
    for (const scheme of ["dark", "light"] as const) {
      await dashk.page.emulateMedia({ colorScheme: scheme });
      await dashk.page.waitForTimeout(400);
      await dashk.page.screenshot({ path: join(folder, `t01-teammate-${scheme}.png`) });
    }

  // Simone steers Concors site, but commands need an Admin to approve: the card waits on Tong under
  // Working, and her Needs you holds nothing.
  const steerers = await openOverview(simone.page);
  await expect(steerers.getByRole("region", { name: "Needs you" })).toHaveCount(0);
  const steerWaiting = steerers
    .getByRole("region", { name: "Working" })
    .locator("[data-overview-waiting]");
  await expect(steerWaiting).toContainText("Changelog page");
  await expect(steerWaiting).toContainText("Waiting on Tong to allow");
  await expect(steerWaiting.getByRole("button", { name: /Allow once|Decline/ })).toHaveCount(0);
  await expect(
    simone.page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: /need you/ }),
  ).toHaveCount(0);
  await shots(simone.page, "6-steerer-overview");

  // Tong's own Overview lists every chat, his Only me one too, beside the Supervisor.
  const his = await openOverview(owners.page);
  await expect(his.getByRole("button", { name: "Review Changelog page" })).toBeVisible();
  await shots(owners.page, "6-admin-overview");
  await his.getByRole("region", { name: "Done" }).getByRole("button", { name: "Done" }).click();
  for (const name of ["Payroll notes", "Offer letters", "Launch plan"])
    await expect(his.getByRole("button", { name: `Open ${name}` })).toBeVisible();

  tong.disconnect();
  for (const each of [dashk, simone, owners]) await each.context.close();
});
