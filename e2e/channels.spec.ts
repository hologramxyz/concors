import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { Browser, Page } from "@playwright/test";
import type { WebSocket as WsSocket } from "ws";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { createDaemonServer, type DaemonServer } from "../packages/daemon/src/server.ts";
import { loadDaemonConfig } from "../packages/daemon/src/config.ts";
import { TestAgentProvider } from "../packages/daemon/src/agents/testing/provider.ts";
import { TestAccountBackend } from "../packages/daemon/src/agents/testing/account.ts";
import {
  encodeIdentity,
  IDENTITY_HEADER,
  type Identity,
} from "../packages/daemon/src/access/identity.ts";
import { FakeDirectMessages, type FakePerson } from "./support/direct-messages.ts";
import { FakeChannels } from "./support/channels.ts";
import { useTestCodex } from "./support/codex-path.ts";
import { test, expect, signedIn } from "./signed-in.ts";

const NodeSocket = createRequire(new URL("../packages/daemon/package.json", import.meta.url))(
  "ws",
) as typeof WsSocket;

/*
 * Channels (docs/channels.md) between Tong, Dashk and Simone: making one, browsing and joining,
 * threads, reactions and the red New line; starting a chat from a thread with what it brings
 * along, its live card back in the thread, and a teammate watching it through the channel's
 * share; a private channel nobody else can find; and a bot tagged in a thread answering there.
 * The control plane is faked (support/channels.ts); the machine is a real daemon.
 */

const SECRET = "e2e-channels-secret";
const HOST = "channels.example";
const SHOTS = process.env["CONCORS_E2E_SHOTS"] ?? "/dev/shm/pw-channel-shots";
let daemon: DaemonServer;
let daemonUrl = "";
let directory = "";
let restorePath: (() => void) | undefined;

test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "concors-channels-"));
  restorePath = useTestCodex(directory);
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
  daemon.app.addHook("onRequest", async (request) => {
    if (request.headers.origin) request.headers.origin = "http://localhost:1420";
  });
  daemonUrl = (await daemon.listen()).replace("http", "ws") + "/ws";
  await mkdir(SHOTS, { recursive: true });
});

test.afterAll(async () => {
  try {
    await daemon?.close();
  } finally {
    restorePath?.();
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

const TONG: FakePerson = { id: "u-tong", name: "Tong" };
const DASHK: FakePerson = { id: "u-dashk", name: "Dashk" };
const SIMONE: FakePerson = { id: "u-simone", name: "Simone" };
const PEOPLE = [TONG, DASHK, SIMONE];

const MACHINE = {
  id: "channels-machine",
  organizationId: "e2e-org",
  createdByUserId: "u-tong",
  name: "Hologram box",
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

const organizations = (owner: boolean) => [
  {
    id: "e2e-org",
    name: "e2e",
    slug: "e2e",
    logo: null,
    isPersonal: true,
    role: "owner",
    createdAt: "2026-09-07T00:00:00.000Z",
  },
  {
    id: "team",
    name: "Hologram",
    slug: "hologram",
    logo: null,
    isPersonal: false,
    role: owner ? "owner" : "member",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
];

/** One person's browser on the machine, signed in, with the control plane faked. */
async function person(
  browser: Browser,
  who: FakePerson,
  identity: Identity,
  channels: FakeChannels,
  options: { width?: number; dark?: boolean } = {},
) {
  const dms = new FakeDirectMessages(PEOPLE, () => false);
  const context = await browser.newContext({
    viewport: { width: options.width ?? 1360, height: 850 },
    colorScheme: options.dark === false ? "light" : "dark",
  });
  const page = await context.newPage();
  await signedIn(page, who.name);
  const owner = identity.owner;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const headers = {
      "access-control-allow-origin": request.headers()["origin"] ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (await channels.handle(route, who)) return;
    if (await dms.handle(route, who)) return;
    const path = new URL(request.url()).pathname;
    const reply = (json: unknown, status = 200) => route.fulfill({ status, headers, json });
    if (path === `/api/v1/machines/${MACHINE.id}/shares`) {
      if (await channels.handleShare(route, MACHINE.id)) return;
      return reply({ shares: [] });
    }
    if (path === "/api/v1/me")
      return reply({
        user: {
          id: who.id,
          name: who.name,
          email: `${who.name.toLowerCase()}@hologram.test`,
          emailVerified: true,
          image: null,
          createdAt: "2026-09-07T00:00:00.000Z",
          updatedAt: "2026-09-07T00:00:00.000Z",
        },
        session: {
          id: "e2e-session",
          expiresAt: "2036-01-01T00:00:00.000Z",
          activeOrganizationId: "team",
        },
      });
    if (path === `/api/v1/machines/${MACHINE.id}/token`)
      return reply({ token: "machine-token", expiresAt: new Date(Date.now() + 600_000) }, 201);
    if (path === "/api/v1/machines") return reply({ machines: owner ? [MACHINE] : [] });
    if (path === `/api/v1/machines/${MACHINE.id}`) return reply({ machine: MACHINE });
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
                owner: { userId: TONG.id, name: TONG.name },
                grants: identity.grants,
              },
            ],
      });
    if (path === "/api/v1/organizations") return reply({ organizations: organizations(owner) });
    if (path === "/api/v1/organizations/team/members")
      return reply({
        members: PEOPLE.map((member, index) => ({
          id: `m-${member.id}`,
          userId: member.id,
          role: index === 0 ? "owner" : "member",
          name: member.name,
          email: `${member.name.toLowerCase()}@hologram.test`,
          image: null,
          createdAt: "2026-12-01T00:00:00.000Z",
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
  await page.getByRole("menuitem", { name: /^Hologram box/ }).click();
  await expect(switcher).toContainText("Hologram box");
  return { page, context };
}

const tongIdentity: Identity = {
  person: { id: TONG.id, name: TONG.name, owner: true },
  owner: true,
  grants: [],
};

async function owner() {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(daemonUrl),
    client: { kind: "test", name: "channels setup", version: "0.0.0" },
    webSocketFactory: (url, protocols) =>
      new NodeSocket(url, protocols, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          [IDENTITY_HEADER]: encodeIdentity(tongIdentity),
        },
      }) as never,
  });
  connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  await expect.poll(() => connection.workspace).not.toBeNull();
  return connection;
}

async function addProject(connection: DaemonConnection, name: string) {
  const projectId = crypto.randomUUID();
  const folder = join(directory, `${name.replaceAll(" ", "-")}-${projectId.slice(0, 8)}`);
  await mkdir(folder, { recursive: true });
  await connection.executeWorkspace({
    type: "workspace.command",
    commandId: crypto.randomUUID(),
    epoch: connection.workspace?.epoch ?? "",
    operation: { kind: "project.add", projectId, name, directory: folder },
  });
  return projectId;
}

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Primary" });
const channelLog = (page: Page, name: string) => page.getByRole("log", { name: `#${name}` });

async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** The launch channel as the mockup has it: a link, a thread with replies, reactions. */
function launch(channels: FakeChannels) {
  const channel = channels.create({
    name: "launch",
    topic: "Everything for the Dec 8 launch",
    by: TONG.id,
    people: [DASHK.id, SIMONE.id],
  });
  const plan = channels.post(
    channel,
    channels.person(SIMONE.id),
    "The launch plan has the new dates: launch post Tuesday, signup email Thursday. The live page is https://concors.dev/pricing",
  );
  channels.react(channel, plan, TONG.id, "👀");
  channels.react(channel, plan, DASHK.id, "👀");
  const hold = channels.post(
    channel,
    channels.person(DASHK.id),
    "Hold the signup email until the pricing page is right. It still says Billed yearly with no monthly price.",
  );
  channels.react(channel, hold, SIMONE.id, "🙌");
  channels.post(
    channel,
    channels.person(SIMONE.id),
    "Agreed. The Team plan shows the same thing.",
    {
      threadId: hold.id,
    },
  );
  channels.post(channel, channels.person(TONG.id), "I will start a chat to fix the copy.", {
    threadId: hold.id,
  });
  return { channel, plan, hold };
}

test("make, browse and join channels; post, reply in a thread, react; the New line", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(180_000);
  for (const dark of [true, false]) {
    const theme = dark ? "dark" : "light";
    const channels = new FakeChannels(PEOPLE, (userId) => userId === TONG.id);
    const { channel } = launch(channels);
    channels.post(channel, channels.person(TONG.id), "Salary notes are in this chat.", {
      cards: [
        {
          id: crypto.randomUUID(),
          machineId: MACHINE.id,
          projectId: crypto.randomUUID(),
          sessionId: crypto.randomUUID(),
          name: "Salary notes",
          status: "needs_you",
          filesChanged: 1,
          updatedAt: new Date().toISOString(),
        },
      ],
    });
    channels.create({
      name: "design",
      topic: "Brand, icons and the site look",
      by: SIMONE.id,
      people: [],
    });
    channels.readAll(channel, TONG.id);
    const tong = await person(browser, TONG, tongIdentity, channels, { dark });
    const page = tong.page;
    const section = sidebar(page).getByRole("region", { name: "Channels" });
    await expect(section.getByRole("button", { name: "launch", exact: true })).toBeVisible();
    // Channels sit above Direct messages.
    const sections = await sidebar(page)
      .getByRole("region")
      .evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")));
    expect(sections.indexOf("Channels")).toBeLessThan(sections.indexOf("Direct messages"));

    // New channel.
    await section.getByRole("button", { name: "New channel or browse" }).click();
    await page.getByRole("menuitem", { name: "New channel" }).click();
    const dialog = page.getByRole("dialog", { name: "New channel" });
    await dialog.getByPlaceholder("like pricing-launch").fill("Pricing Launch");
    await expect(dialog).toContainText("It will be #pricing-launch");
    await dialog.getByPlaceholder("What it is for").fill("The new pricing page");
    await dialog.getByRole("button", { name: "Create channel" }).click();
    await expect(page.getByRole("heading", { name: /pricing-launch/ })).toBeVisible();
    await expect(channelLog(page, "pricing-launch")).toContainText("This is the start of");

    // The launch channel: rows, a link, reactions, a replies row.
    await section.getByRole("button", { name: "launch", exact: true }).click();
    const log = channelLog(page, "launch");
    await expect(log).toContainText("The launch plan has the new dates");
    await expect(log.getByRole("link", { name: "https://concors.dev/pricing" })).toBeVisible();
    await expect(log.getByRole("button", { name: /^👀 2/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(log.getByRole("button", { name: "2 replies" })).toBeVisible();
    await expect(page.getByText("3 people")).toBeVisible();
    await shot(page, `c01-channel-messages-${theme}`);

    // React with the picker, then take it back.
    const hold = log.locator("article", { hasText: "Hold the signup email" }).first();
    await hold.hover();
    await hold.getByRole("button", { name: "Add a reaction" }).first().click();
    await page.getByRole("menuitem", { name: "React ✅" }).click();
    await expect(hold.getByRole("button", { name: /^✅ 1/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.mouse.move(0, 0);
    await shot(page, `c09-reactions-${theme}`);
    expect(
      channels.channels[0]?.messages.find((m) => m.body.startsWith("Hold"))?.reactions,
    ).toContainEqual(expect.objectContaining({ emoji: "✅", userId: TONG.id }));

    // Reply in thread: the one panel on the right.
    await hold.hover();
    await hold.getByRole("button", { name: "Reply in thread" }).click();
    const thread = page.getByRole("complementary", { name: "Thread" });
    await expect(thread).toContainText("Agreed. The Team plan shows the same thing.");
    // "Thread #launch" on one line.
    const heading = await thread.getByRole("heading", { name: "Thread" }).boundingBox();
    const where = await thread.locator("[data-thread-channel]").boundingBox();
    expect(Math.abs((where?.y ?? 0) - (heading?.y ?? 0))).toBeLessThan(4);
    await expect(thread).toContainText("2 replies");
    const reply = thread.getByRole("textbox", { name: "Reply in thread" });
    await reply.fill("Monthly price goes under each plan.");
    await reply.press("Enter");
    await expect(thread).toContainText("Monthly price goes under each plan.");
    await expect(log.getByRole("button", { name: "3 replies" })).toBeVisible();
    await shot(page, `c02-thread-open-${theme}`);
    await thread.getByRole("button", { name: "Close thread" }).click();
    await expect(thread).toHaveCount(0);

    // Browse: public channels, Join; a public channel can be read before joining.
    await section.getByRole("button", { name: "Browse channels" }).click();
    const list = page.getByRole("list", { name: "Public channels" });
    await expect(list).toContainText("launch");
    await expect(list).toContainText("design");
    await shot(page, `c08-browse-${theme}`);
    await list.getByRole("button", { name: /^design/ }).click();
    await expect(page.getByText("You are reading #design.")).toBeVisible();
    await page.getByRole("button", { name: "Join channel" }).click();
    await expect(page.getByRole("textbox", { name: "Message #design" })).toBeVisible();
    await expect(section.getByRole("button", { name: "design" })).toBeVisible();

    // The New line: Simone wrote while Tong was away.
    channels.post(
      channel,
      channels.person(SIMONE.id),
      "@Tong the docs search fix is in pull request #210.",
    );
    channels.post(channel, channels.person(SIMONE.id), "And the pricing copy is ready for a look.");
    await expect(
      section.getByRole("button", { name: /^launch, unread$|^launch, \d+ mention/ }),
    ).toBeVisible();
    await section.getByRole("button", { name: /^launch(,|$)/ }).click();
    const newLine = log.getByRole("separator", { name: "New messages" });
    await expect(newLine).toBeVisible();
    // Its rule is the same red as its label, in both themes.
    const [rule, label] = await newLine.evaluate((line) => [
      getComputedStyle(line.firstElementChild ?? line).backgroundColor,
      getComputedStyle(line).color,
    ]);
    expect(rule).toBe(label);
    expect(rule).toBe(
      await page.evaluate(() => {
        const probe = document.createElement("span");
        probe.style.color = "var(--destructive)";
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      }),
    );
    // Grouped: Simone's second message drops her face and name.
    await expect(log.locator("article", { hasText: "pricing copy is ready" })).not.toContainText(
      "Simone",
    );
    await shot(page, `c07-new-line-${theme}`);
    const composer = page.getByRole("textbox", { name: "Message #launch" });
    await composer.fill("Looking now.");
    await composer.press("Enter");
    await expect(log).toContainText("Looking now.");
    await expect(newLine).toHaveCount(0);

    // Dashk sees Tong's reaction and reply.
    const dashk = await person(
      browser,
      DASHK,
      { person: { id: DASHK.id, name: DASHK.name }, owner: false, grants: [] },
      channels,
      { dark },
    );
    await sidebar(dashk.page)
      .getByRole("region", { name: "Channels" })
      .getByRole("button", { name: /^launch(,|$)/ })
      .click();
    const theirs = channelLog(dashk.page, "launch");
    await expect(theirs.getByRole("button", { name: /^✅ 1/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(theirs.getByRole("button", { name: "3 replies" })).toBeVisible();
    // A chat he cannot open is only "Private chat", never its name.
    await expect(theirs.locator('[data-session-card="private"]')).toContainText("Private chat");
    await expect(theirs).not.toContainText("Salary notes,");
    await shot(dashk.page, `c10-teammate-view-${theme}`);
    for (const each of [tong, dashk]) await each.context.close();
  }
});

test("start a chat from a thread: it brings the thread along, its card goes in the thread, the channel can watch", async ({
  browser,
  page: _cleanup,
}) => {
  test.setTimeout(240_000);
  const tong = await owner();
  const site = await addProject(tong, "Concors site");
  for (const dark of [true, false]) {
    const theme = dark ? "dark" : "light";
    const channels = new FakeChannels(PEOPLE, (userId) => userId === TONG.id);
    const { channel } = launch(channels);
    channels.readAll(channel, TONG.id);
    const tongPage = await person(browser, TONG, tongIdentity, channels, { dark });
    const page = tongPage.page;
    await sidebar(page)
      .getByRole("region", { name: "Channels" })
      .getByRole("button", { name: "launch", exact: true })
      .click();
    const log = channelLog(page, "launch");
    const row = log.locator("article", { hasText: "Hold the signup email" }).first();
    await row.hover();
    await row.getByRole("button", { name: "More message actions" }).click();
    await page.getByRole("menuitem", { name: "Start a chat from this thread" }).click();
    const dialog = page.getByRole("dialog", { name: "Start a chat" });
    await expect(dialog).toContainText("From a thread in #launch.");
    await expect(dialog.getByRole("list", { name: "Bring along" })).toContainText(
      "Thread: Hold the signup email",
    );
    await expect(dialog.getByRole("button", { name: "Can watch" })).toBeVisible();
    await expect(dialog).toContainText("Hologram box / Concors site");
    await dialog
      .getByRole("textbox", { name: "What should it do?" })
      .fill("Show the monthly price under each yearly plan. Fix the Team plan too.");
    // Add more: the link posted in the channel.
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("menuitem", { name: "concors.dev/pricing" }).click();
    await expect(dialog.getByRole("list", { name: "Bring along" })).toContainText(
      "concors.dev/pricing",
    );
    // Add stays, and waits while nothing more is left to bring.
    await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
    await shot(page, `c03-start-chat-dialog-${theme}`);
    await dialog.getByRole("button", { name: "Start chat" }).click();
    await expect(dialog).toHaveCount(0, { timeout: 30_000 });

    // The chat beside the channel: its first message carries what it brought along.
    const chat = page.locator('[data-dm-chat-panel="beside"]');
    await expect(chat).toBeVisible();
    await expect(chat).toContainText("Show the monthly price");
    await expect(chat).toContainText("Thread: Hold the signup email");
    await expect(chat).toContainText("concors.dev/pricing");
    // Each chip keeps the icon it had in Bring along.
    await expect(
      chat.getByRole("button", { name: "Thread: Hold the signup email" }).locator("svg"),
    ).toHaveAttribute("data-attachment-kind", "thread");
    await expect(
      chat.getByRole("button", { name: "concors.dev/pricing" }).locator("svg"),
    ).toHaveAttribute("data-attachment-kind", "link");
    await shot(page, `c04-chat-beside-channel-${theme}`);
    // Back to the thread: its card is there.
    await chat.getByRole("button", { name: "Back" }).click();
    const thread = page.getByRole("complementary", { name: "Thread" });
    await expect(thread).toContainText("Started a chat in Concors site.");
    await expect(thread.getByRole("button", { name: /^Show the monthly price/ })).toBeVisible();
    await shot(page, `c05-card-in-thread-${theme}`);

    // Shared with the channel at Can watch.
    const share = channels.shares.at(-1);
    expect(share).toMatchObject({ conversationId: channel.id, role: "watch", projectId: site });

    // Files & links: the chat started here, and the link posted.
    await page.getByRole("tab", { name: "Files & links" }).click();
    await expect(
      page.getByRole("region", { name: "Made by chats from this channel" }),
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Posted here" })).toContainText(
      "concors.dev/pricing",
    );
    await shot(page, `c06-files-and-links-${theme}`);
    await page.getByRole("tab", { name: "Messages" }).click();

    // Dashk is in the channel: the machine lets him watch the chat it shares with it.
    const dashkIdentity: Identity = {
      person: { id: DASHK.id, name: DASHK.name },
      owner: false,
      grants: [{ p: site, s: share?.sessionId, r: "watch" }],
    };
    const dashk = await person(browser, DASHK, dashkIdentity, channels, { dark });
    await sidebar(dashk.page)
      .getByRole("region", { name: "Channels" })
      .getByRole("button", { name: /^launch(,|$)/ })
      .click();
    const theirs = channelLog(dashk.page, "launch");
    await theirs.getByRole("button", { name: "3 replies" }).click();
    const theirThread = dashk.page.getByRole("complementary", { name: "Thread" });
    const card = theirThread.getByRole("button", { name: /^Show the monthly price/ });
    await expect(card).toBeVisible();
    await card.click();
    await expect(dashk.page.getByText("You can watch this chat.", { exact: false })).toBeVisible({
      timeout: 20_000,
    });
    await shot(dashk.page, `c11-teammate-watches-${theme}`);

    for (const each of [tongPage, dashk]) await each.context.close();
  }
  tong.disconnect();
});

test("a private channel is hidden from everyone not in it", async ({ browser, page: _cleanup }) => {
  test.setTimeout(90_000);
  const channels = new FakeChannels(PEOPLE, () => false);
  launch(channels);
  const hiring = channels.create({
    name: "hiring",
    topic: "Designer search",
    private: true,
    by: SIMONE.id,
    people: [TONG.id],
  });
  channels.post(hiring, channels.person(SIMONE.id), "Mia can start on the 14th.");
  const tong = await person(browser, TONG, tongIdentity, channels);
  await expect(
    sidebar(tong.page)
      .getByRole("region", { name: "Channels" })
      .getByRole("button", { name: /^hiring/ }),
  ).toBeVisible();
  const dashk = await person(
    browser,
    DASHK,
    { person: { id: DASHK.id, name: DASHK.name }, owner: false, grants: [] },
    channels,
  );
  const section = sidebar(dashk.page).getByRole("region", { name: "Channels" });
  await expect(section.getByRole("button", { name: /^launch(,|$)/ })).toBeVisible();
  await expect(section.getByRole("button", { name: /^hiring/ })).toHaveCount(0);
  await section.getByRole("button", { name: "Browse channels" }).click();
  const list = dashk.page.getByRole("list", { name: "Public channels" });
  await expect(list).toContainText("launch");
  await expect(list).not.toContainText("hiring");
  // Its name is not taken from him: he can make a public #hiring of his own.
  await dashk.page.getByRole("main").getByRole("button", { name: "New channel" }).click();
  const dialog = dashk.page.getByRole("dialog", { name: "New channel" });
  await dialog.getByPlaceholder("like pricing-launch").fill("hiring");
  await dialog.getByRole("button", { name: "Create channel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(channelLog(dashk.page, "hiring")).toContainText("This is the start of");
  expect(channels.channels.filter((c) => c.name === "hiring").map((c) => c.private)).toEqual([
    true,
    false,
  ]);
  for (const each of [tong, dashk]) await each.context.close();
});

test("a bot tagged in a thread answers in the thread", async ({ browser, page: _cleanup }) => {
  test.setTimeout(120_000);
  const tong = await owner();
  const site = await addProject(tong, "Bot site");
  const made = await tong.requestBot(
    {
      kind: "create",
      name: "Growthooor",
      job: "",
      projectId: site,
      provider: "codex",
      model: null,
    },
    crypto.randomUUID(),
  );
  if (made.outcome.status !== "ok") throw new Error(made.outcome.message);
  const channels = new FakeChannels(
    PEOPLE,
    () => true,
    () => "Holding it. I moved the send to Thursday.",
  );
  const { channel } = launch(channels);
  channels.addBot(channel, {
    machineId: MACHINE.id,
    botId: made.outcome.bot?.id ?? "",
    name: "Growthooor",
    owner: TONG.id,
  });
  const tongPage = await person(browser, TONG, tongIdentity, channels);
  const page = tongPage.page;
  await sidebar(page)
    .getByRole("region", { name: "Channels" })
    .getByRole("button", { name: /^launch(,|$)/ })
    .click();
  await expect(page.getByText("3 people, 1 bot")).toBeVisible();
  await channelLog(page, "launch").getByRole("button", { name: "2 replies" }).click();
  const thread = page.getByRole("complementary", { name: "Thread" });
  const reply = thread.getByRole("textbox", { name: "Reply in thread" });
  await reply.fill("@Gro");
  await page
    .getByRole("listbox", { name: "Mention" })
    .getByRole("option", { name: /Growthooor/ })
    .click();
  await reply.pressSequentially("hold the signup email please");
  await reply.press("Enter");
  await expect(
    thread.getByRole("status").filter({ hasText: "Growthooor is answering" }),
  ).toBeVisible({
    timeout: 10_000,
  });
  await expect(thread.locator('[data-dm-message="bot"]')).toContainText("Holding it.", {
    timeout: 20_000,
  });
  await expect(channelLog(page, "launch").getByRole("button", { name: "4 replies" })).toBeVisible();
  await tongPage.context.close();
  tong.disconnect();
});
