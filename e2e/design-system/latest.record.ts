import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, signedIn, test } from "../signed-in.ts";
import { chooseProvider } from "../support/agents.ts";
import { seedProject } from "../support/projects.ts";
import { openBot } from "../support/team-bot.ts";
import { openSettingsPage } from "../support/settings-pages.ts";

/**
 * The design system on main's team screens: the signed-in sidebar, the Tasks board and list, a
 * channel with a bot's message and its cards, a direct message with a bot, Artifacts, Pull requests
 * and Settings → Team, light and dark, in screens/design-system-latest/; with a selected row next to
 * a hovered one, a field's outline, a schedule run that needs input, the Settings sidebar, a
 * workspace with several chats, an open menu, the search fields (Tasks, the command palette, the
 * model picker), a Settings page with several blocks, the sidebar footer at two window heights and
 * the bot DM and a private channel at one size. The team is made up and
 * served by page routes; nothing reaches a server. Run with DS_CAPTURE=latest.record.ts and
 * playwright.config.ts (--project=light: each test takes both themes itself). DS_ONLY=board takes
 * only the Tasks board, as `<nn>-tasks-board-<before|after>`, with DS_BOARD naming which; DS_SHOTS
 * (an absolute path, or relative to the repository) changes the folder.
 */
const folder = process.env["DS_SHOTS"] ?? "screens/design-system-latest";
const shots = folder.startsWith("/") ? folder : join(import.meta.dirname, "../..", folder);
const user = "e2e-user";
const team = { id: "northwind", name: "Northwind", owner: user };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const day = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const members = [
  { id: user, name: "Riley Park", image: null },
  { id: "sam", name: "Sam Okafor", image: null },
  { id: "ana", name: "Ana Lima", image: null },
];
const bots = [
  {
    id: "scout",
    name: "scout",
    owner: user,
    model: "openai/gpt-5",
    appearance: null,
    sharedWith: [],
    canDm: true,
    role: "Keeps the board current",
    instructions: "Keep the board current and open pull requests for small fixes.",
  },
];
const room = (
  id: string,
  name: string,
  kind: "dm" | "channel",
  people: string[],
  botIds: string[],
  lastAt: string | null,
  visibility: "public" | "private" = "public",
) => ({ id, name, kind, topic: "", description: "", visibility, people, bots: botIds, lastAt });
const rooms = [
  room("design", "design", "channel", [user, "sam", "ana"], ["scout"], minutesAgo(3)),
  room("general", "general", "channel", [user, "sam", "ana"], [], minutesAgo(1)),
  room("releases", "releases", "channel", [user, "sam"], ["scout"], null),
  room("leads", "leads", "channel", [user, "ana"], [], null, "private"),
  room("scout-dm", "scout", "dm", [user], ["scout"], minutesAgo(30), "private"),
  room("sam-dm", "Sam Okafor", "dm", [user, "sam"], [], minutesAgo(90), "private"),
];
const task = (
  number: number,
  title: string,
  stage: string,
  extra: Record<string, unknown> = {},
) => ({
  id: "task-" + number,
  number,
  title,
  stage,
  botId: null,
  userId: user,
  description: null,
  assigneeId: null,
  priority: "none",
  position: number,
  createdAt: minutesAgo(600),
  ...extra,
});
const tasks = [
  task(18, "Sketch the team invite flow", "backlog", { priority: "low", labels: ["Teams"] }),
  task(17, "Audit empty states across the app", "todo", { priority: "medium", assigneeId: "ana" }),
  task(16, "Move release notes into the app", "todo", { priority: "low", estimate: 2 }),
  task(12, "Ship the onboarding checklist", "working", {
    priority: "urgent",
    assigneeId: "sam",
    labels: ["Onboarding", "Web"],
    dueDate: day(0),
    estimate: 3,
    commentCount: 4,
  }),
  task(14, "Tidy the billing page copy", "working", { priority: "high", assigneeId: user }),
  task(13, "Review the checklist pull request", "review", {
    priority: "medium",
    assigneeId: "ana",
    botId: "scout",
    userId: null,
    labels: ["Onboarding"],
  }),
  task(9, "Pick the new default theme", "done", { priority: "low", assigneeId: user }),
  task(8, "Remove the old settings page", "done", { assigneeId: "sam" }),
];
const pulls = [
  {
    id: "pr-412",
    repository: "northwind/app",
    number: 412,
    title: "Onboarding checklist",
    mergedAt: null,
  },
];
const artifacts = [
  { id: "preview", title: "Checklist preview", url: "https://example.com/checklist", body: null },
  {
    id: "notes",
    title: "Release notes draft",
    url: null,
    body: "The checklist ships this week.\nThe billing page copy is tidier.",
  },
];
const actions = [
  {
    id: "review",
    turnId: "turn-1",
    machine: "machine",
    project: "project",
    status: "done",
    operation: { kind: "inspect_pr", repository: "northwind/app", number: 412 },
  },
  {
    // A merge waits for its requester's approval: the work line's yellow pill.
    id: "merge",
    turnId: "turn-1",
    machine: "machine",
    project: "project",
    status: "pending",
    operation: { kind: "merge_pr", repository: "northwind/app", number: 412 },
  },
];
const view = {
  members,
  rooms,
  bots,
  tasks,
  pulls,
  artifacts,
  actions: [],
  invites: [
    { id: "invite", email: "jo@example.com", canRevoke: true, createdAt: minutesAgo(2000) },
  ],
};
const message = (
  id: string,
  from: { userId?: string; botId?: string },
  text: string,
  minutes: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  userId: from.userId ?? null,
  botId: from.botId ?? null,
  threadId: null,
  text,
  cards: [],
  createdAt: minutesAgo(minutes),
  ...extra,
});
const conversations: Record<string, unknown> = {
  design: {
    messages: [
      message(
        "m1",
        { userId: "sam" },
        "Can someone take the onboarding checklist? It is the last thing before the release.",
        42,
      ),
      message(
        "m2",
        { userId: user },
        "@scout can you make a task for it and get a first pass going?",
        40,
      ),
      message(
        "m3",
        { botId: "scout" },
        "I made a task for it and opened a pull request with a first pass. The preview is up, and I read the pull request on your machine.",
        38,
        {
          cards: [
            { kind: "task", id: "task-13" },
            { kind: "pr", id: "pr-412" },
            { kind: "artifact", id: "preview" },
            { kind: "action", id: "review" },
            { kind: "action", id: "merge" },
          ],
        },
      ),
      message("m4", { userId: "ana" }, "Looks good, I will review it after lunch.", 12, {
        threadId: "m3",
      }),
      message("m5", { userId: "ana" }, "The empty states audit is on the board too.", 3),
    ],
    reactions: [
      { messageId: "m3", userId: "sam", emoji: "👍" },
      { messageId: "m3", userId: user, emoji: "👍" },
      { messageId: "m3", userId: "ana", emoji: "🎉" },
    ],
    turns: [],
    actions,
  },
  "scout-dm": {
    messages: [
      message("d1", { userId: user }, "What is in review right now?", 31),
      message(
        "d2",
        { botId: "scout" },
        "One task is in review: **Review the checklist pull request**, with Ana.\n\nTo try the checklist locally:\n\n```sh\npnpm --filter @concors/desktop dev\n```",
        30,
        { cards: [{ kind: "task", id: "task-13" }] },
      ),
      message("d3", { userId: user }, "Can you ask Ana to look at it today?", 6),
      message("d4", { botId: "scout" }, "I sent her a note on the task.", 5),
      message("d5", { botId: "scout" }, "She usually replies within the hour.", 5),
    ],
    reactions: [],
    turns: [],
    actions: [],
  },
};

async function mockTeam(page: Page) {
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") return route.fulfill({ json: {} });
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          teams: [team],
          invitations: [{ id: "guild", name: "Design guild" }],
          models: ["openai/gpt-5"],
          turnReserve: 250000,
          micros: 18_400_000,
          spent: 6_250_000,
          held: 250_000,
          ledger: [
            {
              at: minutesAgo(38),
              bot: "scout",
              model: "openai/gpt-5",
              status: "charged",
              cost: 37000,
              charged: 41000,
            },
            {
              at: minutesAgo(30),
              bot: "scout",
              model: "openai/gpt-5",
              status: "charged",
              cost: 21000,
              charged: 23000,
            },
          ],
        },
      });
    if (path.endsWith("/team/" + team.id)) return route.fulfill({ json: view });
    const roomId = /\/rooms\/([^/]+)$/.exec(path)?.[1];
    if (roomId)
      return route.fulfill({
        json: conversations[roomId] ?? { messages: [], reactions: [], turns: [], actions: [] },
      });
    return route.fallback();
  });
}

async function characters(page: Page) {
  // The bots' characters settle before a shot, as they would after a moment in the app.
  const marks = page.locator("[data-bot-avatar]");
  for (const mark of await marks.all())
    await expect(mark.locator('[data-material-status="ready"], [data-body-glyph]').first())
      .toBeVisible({ timeout: 15000 })
      .catch(() => undefined);
}

async function prepare(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
    localStorage.setItem(
      "concors.notifications.v2",
      JSON.stringify({ sound: false, desktop: false }),
    );
  });
  await signedIn(page, "Riley Park", undefined, { teamPilot: true });
  await mockTeam(page);
}

const themes = ["light", "dark"] as const;

async function inTheme(page: Page, theme: (typeof themes)[number]) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.reload();
  await page.getByRole("navigation", { name: "Primary" }).waitFor();
}

async function take(page: Page, name: string, clip?: { width: number }) {
  await page.mouse.move(1430, 890);
  await characters(page);
  await page.waitForTimeout(600);
  await page.screenshot({
    path: join(shots, name + ".png"),
    ...(clip ? { clip: { x: 0, y: 0, width: clip.width, height: 900 } } : {}),
  });
}

/** A part of the page, with some room around it. */
async function takeArea(
  page: Page,
  name: string,
  boxes: ({ x: number; y: number; width: number; height: number } | null)[],
  room = 16,
) {
  const found = boxes.filter((box) => box !== null);
  if (found.length !== boxes.length) throw new Error(`${name}: an area has no box`);
  const left = Math.max(0, Math.min(...found.map((b) => b.x)) - room);
  const top = Math.max(0, Math.min(...found.map((b) => b.y)) - room);
  const right = Math.max(...found.map((b) => b.x + b.width)) + room;
  const bottom = Math.max(...found.map((b) => b.y + b.height)) + room;
  await page.screenshot({
    path: join(shots, name + ".png"),
    clip: { x: left, y: top, width: right - left, height: bottom - top },
  });
}

async function openTasks(page: Page) {
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: "Tasks", exact: true })
    .click();
  await teamScope(page, "Task board");
  await expect(page.getByRole("button", { name: "New task" })).toBeVisible();
}

/** Tasks and Artifacts open on Personal; the header's menu picks the team. */
async function teamScope(page: Page, label: "Task board" | "Artifacts") {
  await page.getByRole("button", { name: `${label}: Personal` }).click();
  await page.getByRole("menuitemradio", { name: /Northwind/ }).click();
}

test("design system latest capture: Tasks board", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== "board" && process.env["DS_ONLY"] !== undefined);
  mkdirSync(shots, { recursive: true });
  await prepare(page);
  await page.goto("/?view=teams");
  for (const theme of themes) {
    await inTheme(page, theme);
    await openTasks(page);
    await page.getByRole("button", { name: "Board", exact: true }).click();
    const board = process.env["DS_BOARD"];
    await take(page, board ? `09-tasks-board-${board}-${theme}` : `02-tasks-board-${theme}`);
  }
  if (process.env["DS_BOARD"]) return;
  // Five columns share a 1280 window too, without scrolling.
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const theme of themes) {
    await inTheme(page, theme);
    await openTasks(page);
    await page.getByRole("button", { name: "Board", exact: true }).click();
    await take(page, `02-tasks-board-1280x800-${theme}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("design system latest capture: team screens", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined);
  test.setTimeout(8 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-latest-"));
  try {
    for (const [name, remote] of [
      ["app", "https://github.com/hologram/app.git"],
      ["site", "https://github.com/hologram/site.git"],
    ] as const) {
      execFileSync("git", ["init", "--quiet", join(root, "northwind", name)]);
      execFileSync("git", ["-C", join(root, "northwind", name), "remote", "add", "origin", remote]);
    }
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "northwind", join(root, "northwind"));
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    for (const theme of themes) {
      await inTheme(page, theme);
      await openTasks(page);
      await page.getByRole("button", { name: "Board", exact: true }).click();
      await take(page, `01-sidebar-${theme}`, { width: 232 });
      // The account row's name and team fit at the default sidebar width.
      const account = page.locator('[aria-label^="Account: "] span.truncate');
      expect(await account.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
        0,
      );
      // Tasks is selected; Artifacts below it is hovered.
      const artifactsRow = sidebar.getByRole("button", { name: "Artifacts", exact: true });
      await artifactsRow.hover();
      await page.waitForTimeout(400);
      const selectedRow = await sidebar
        .getByRole("button", { name: "Tasks", exact: true })
        .boundingBox();
      const pair = [
        selectedRow && { ...selectedRow, x: 0, width: 232 },
        await artifactsRow.boundingBox(),
      ];
      await takeArea(page, `10-selected-vs-hover-${theme}`, pair);
      await take(page, `02-tasks-board-${theme}`);
      const taskSearch = page.getByRole("textbox", { name: "Search tasks" });
      await takeArea(
        page,
        `16-search-fields-tasks-${theme}`,
        [await taskSearch.locator("xpath=..").boundingBox()],
        24,
      );
      await page.getByRole("button", { name: "List", exact: true }).click();
      await take(page, `03-tasks-list-${theme}`);
      await page.getByRole("button", { name: "Board", exact: true }).click();

      await sidebar.getByRole("button", { name: "design", exact: true }).click();
      await expect(page.locator("[data-team-card]").first()).toBeVisible();
      await take(page, `04-channel-bot-message-${theme}`);

      await sidebar.getByRole("button", { name: "scout", exact: true }).click();
      await expect(page.getByText("To try the checklist locally:")).toBeVisible();
      await take(page, `05-agent-dm-${theme}`);
      // The bot DM and a private channel at one window size, so their columns can be compared
      // (person DMs became private channels on main).
      await take(page, `20-bot-dm-${theme}`);
      await sidebar.getByRole("button", { name: "leads", exact: true }).click();
      await expect(page.getByText(/This is the start of #leads/)).toBeVisible();
      await take(page, `21-private-channel-${theme}`);

      await sidebar.getByRole("button", { name: "Artifacts", exact: true }).click();
      await teamScope(page, "Artifacts");
      await expect(page.getByRole("heading", { name: "From the team" })).toBeVisible();
      await page.getByRole("button", { name: "Read", exact: true }).click();
      await take(page, `06-artifacts-${theme}`);

      await sidebar.getByRole("button", { name: "Pull requests", exact: true }).click();
      await expect(page.getByText("Show pull requests in workspaces")).toBeVisible({
        timeout: 20000,
      });
      await take(page, `07-pull-requests-${theme}`);

      await page.getByRole("button", { name: /^Account: / }).click();
      await page.getByRole("menuitem", { name: "Team settings", exact: true }).click();
      await expect(page.getByRole("region", { name: "Members" })).toBeVisible();
      await take(page, `08-settings-team-${theme}`);
      const email = page.getByRole("textbox", { name: "Teammate’s email" });
      await email.scrollIntoViewIfNeeded();
      await takeArea(page, `11-field-outline-${theme}`, [
        await page.locator("form").filter({ has: email }).boundingBox(),
      ]);
      await page.keyboard.press("Escape");
      await page.goto("/?view=teams");
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: schedule run that needs input", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "schedule");
  mkdirSync(shots, { recursive: true });
  const directory = await mkdtemp(join(tmpdir(), "concors-design-system-schedule-"));
  // The daemon's schedule list, with its last run waiting for input: a run only gets there when an
  // agent stops to ask, which the test providers do not do.
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
    const server = client.connectToServer();
    client.onMessage((message) => server.send(message));
    server.onMessage((message) => {
      if (typeof message !== "string" || !message.includes('"schedule.list"'))
        return client.send(message);
      const parsed = JSON.parse(message) as {
        type?: string;
        schedules?: { runs: unknown[] }[] | null;
      };
      if (parsed.type !== "schedule.list" || !parsed.schedules) return client.send(message);
      for (const schedule of parsed.schedules)
        schedule.runs = [
          {
            id: "6f1c3a52-8d9b-4b7e-9a51-3c2d1e0f4a10",
            scheduledAt: minutesAgo(6),
            startedAt: minutesAgo(6),
            finishedAt: null,
            sessionId: null,
            turnId: null,
            status: "needs_input",
            message: null,
          },
          ...schedule.runs,
        ];
      client.send(JSON.stringify(parsed));
    });
  });
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "northwind", directory);
    await openSettingsPage(page, "Schedules");
    await page.getByRole("button", { name: "New schedule", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name", { exact: true }).fill("Morning triage");
    await dialog.getByLabel("Prompt", { exact: true }).fill("Triage new issues");
    await dialog.getByRole("button", { name: "Create schedule", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole("article").getByText("Needs input", { exact: true }).first(),
    ).toBeVisible();
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(600);
      await page.screenshot({ path: join(shots, `12-schedule-needs-input-${theme}.png`) });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

async function send(page: Page, message: string) {
  const composer = page.getByRole("textbox", { name: "Message Codex" }).filter({ visible: true });
  const button = page
    .getByRole("button", { name: "Send message", exact: true })
    .filter({ visible: true });
  await expect(composer).toBeEnabled();
  await expect(async () => {
    await composer.fill(message, { timeout: 1_000 });
    await expect(button).toBeEnabled({ timeout: 1_000 });
  }).toPass();
  await button.click();
}

test("design system latest capture: Settings sidebar, workspace rows and a menu", async ({
  page,
}) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "rows");
  test.setTimeout(4 * 60_000);
  mkdirSync(shots, { recursive: true });
  const directory = await mkdtemp(join(tmpdir(), "concors-design-system-rows-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "northwind", directory);
    for (const message of [
      "Tidy the billing copy",
      "Sketch the invite flow",
      "Audit empty states",
    ]) {
      await page.getByRole("button", { name: "New tab", exact: true }).click();
      await chooseProvider(page);
      await send(page, message);
    }
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const rows = sidebar
      .getByRole("list", { name: "northwind tabs" })
      .locator("li[data-sidebar-row]");
    await expect(rows).toHaveCount(4);
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(600);
      await page.screenshot({
        path: join(shots, `14-workspace-rows-${theme}.png`),
        clip: { x: 0, y: 0, width: 232, height: 900 },
      });
      const last = rows.last();
      await last.hover();
      await last.getByRole("button", { name: /^Actions for / }).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await menu.getByRole("menuitem").first().hover();
      await page.waitForTimeout(400);
      await page.screenshot({ path: join(shots, `15-menu-open-${theme}.png`) });
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await sidebar.getByRole("button", { name: "Search", exact: true }).click();
      const palette = page.getByRole("dialog", { name: "Search", exact: true });
      await expect(palette).toBeVisible();
      await page.waitForTimeout(400);
      await takeArea(page, `16-search-fields-palette-${theme}`, [await palette.boundingBox()], 24);
      await page.keyboard.press("Escape");
      await expect(palette).toBeHidden();
    }
    await page.getByRole("button", { name: /^Account: / }).click();
    await page.getByRole("menuitem", { name: /^Settings/ }).click();
    const settings = page.getByRole("navigation", { name: "Settings" });
    await expect(settings).toBeVisible();
    // Whether the Settings list still fits at this window height, for the report.
    const fit = await settings.locator(".overflow-y-auto").evaluate((list) => ({
      scrollHeight: list.scrollHeight,
      clientHeight: list.clientHeight,
    }));
    writeFileSync(join(tmpdir(), "concors-settings-sidebar-fit.json"), JSON.stringify(fit));
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(600);
      await page.screenshot({
        path: join(shots, `13-settings-sidebar-${theme}.png`),
        clip: { x: 0, y: 0, width: 216, height: 900 },
      });
    }
    await openSettingsPage(page, "Appearance");
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(600);
      await page.screenshot({ path: join(shots, `17-settings-general-${theme}.png`) });
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("design system latest capture: sidebar footer", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "footer");
  mkdirSync(shots, { recursive: true });
  await prepare(page);
  await page.goto("/?view=teams");
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  for (const theme of themes) {
    await inTheme(page, theme);
    for (const size of [
      { width: 1440, height: 900 },
      { width: 1280, height: 640 },
    ]) {
      await page.setViewportSize(size);
      await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
      await page.mouse.move(size.width - 10, size.height - 10);
      await characters(page);
      await page.waitForTimeout(600);
      await page.screenshot({
        path: join(shots, `19-sidebar-footer-${size.width}x${size.height}-${theme}.png`),
      });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
});

test("design system latest capture: model picker search", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "picker");
  mkdirSync(shots, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  const button = await openBot(page);
  await button("Bot model").click();
  const picker = page.getByRole("dialog", { name: "Choose a model" });
  await expect(picker).toBeVisible();
  for (const theme of themes) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.waitForTimeout(600);
    await takeArea(
      page,
      `16-search-fields-model-picker-${theme}`,
      [await picker.boundingBox()],
      24,
    );
  }
});

test("design system latest capture: main's new screens", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "new");
  test.setTimeout(6 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-new-"));
  try {
    execFileSync("git", ["init", "--quiet", join(root, "app")]);
    execFileSync("git", [
      "-C",
      join(root, "app"),
      "remote",
      "add",
      "origin",
      "https://github.com/hologram/app.git",
    ]);
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", join(root, "app"));
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    for (const theme of themes) {
      await inTheme(page, theme);
      // Tasks opens on Personal: the Personal and Team switch and the view switch beside it.
      await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
      await expect(page.getByRole("button", { name: "Task board: Personal" })).toBeVisible();
      await take(page, `34-personal-team-switch-${theme}`);
      // The header dropdown, open.
      await page.getByRole("button", { name: "Task board: Personal" }).click();
      await expect(page.getByRole("menuitemradio", { name: /Northwind/ })).toBeVisible();
      await take(page, `33-header-dropdowns-${theme}`);
      await page.getByRole("menuitemradio", { name: /Northwind/ }).click();
      // A select, open: the task editor's Status.
      await page.getByRole("button", { name: "New task" }).click();
      await page.getByRole("combobox", { name: "Status", exact: true }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await take(page, `36-select-open-${theme}`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      // The team's artifacts and their edit dialog.
      await sidebar.getByRole("button", { name: "Artifacts", exact: true }).click();
      await teamScope(page, "Artifacts");
      await page.getByRole("button", { name: "Actions for Checklist preview" }).click();
      await page.getByRole("menuitem", { name: /Edit/ }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await take(page, `35-artifact-dialogs-${theme}`);
      await page.keyboard.press("Escape");
      await page.goto("/?view=teams");
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: bot bubbles", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "bubbles");
  test.setTimeout(4 * 60_000);
  mkdirSync(shots, { recursive: true });
  await prepare(page);
  await page.goto("/?view=teams");
  for (const theme of themes) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await inTheme(page, theme);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    await sidebar.getByRole("button", { name: "scout", exact: true }).click();
    await expect(page.getByText("She usually replies within the hour.")).toBeVisible();
    // Your last message hovered, so its actions show under its bubble.
    await take(page, `37-bot-bubbles-${theme}`);
    await page.getByText("Can you ask Ana to look at it today?").hover();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shots, `37-bot-bubbles-hover-${theme}.png`) });
    // A phone's width: the same bubbles, the whole row wide.
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByText("She usually replies within the hour.")).toBeVisible();
    await characters(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(shots, `38-bot-bubbles-phone-${theme}.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  }
});
