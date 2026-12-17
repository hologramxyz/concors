import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, signedIn, test } from "../signed-in.ts";
import { chooseProvider, openStepRuns } from "../support/agents.ts";
import { seedProject } from "../support/projects.ts";
import { openBot } from "../support/team-bot.ts";
import { openSettingsPage } from "../support/settings-pages.ts";
import { inkGaps } from "../support/composer.ts";
import { skipSetup } from "../support/setup.ts";

/**
 * The design system on main's team screens: the signed-in sidebar, Tasks (the board, the list and
 * the review queue of this machine's coding sessions), a
 * channel with a bot's message and its cards, a direct message with a bot, Artifacts, Pull requests
 * and Settings → Team, light and dark, in screens/design-system-latest/; with a selected row next to
 * a hovered one, a field's outline, a schedule run that needs input, the Settings sidebar, a
 * workspace with several chats, an open menu, the search fields (Tasks, the command palette, the
 * model picker), a Settings page with several blocks, the sidebar footer at two window heights and
 * the bot DM and a private channel at one size. The team is made up and
 * served by page routes; nothing reaches a server. Run with DS_CAPTURE=latest.record.ts and
 * playwright.config.ts (--project=light: each test takes both themes itself). DS_ONLY names one
 * test (tasks, schedule, rows, footer, picker, new, bubbles, fields,
 * panes, tabs, composer, marks, split, activity, headers, badge, models, empty, edge, cards, fades); DS_SHOTS (an absolute path, or
 * relative to the repository) changes the folder.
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
    // Across two days: yesterday's stretch and today's, each under its time divider.
    messages: [
      message("d0", { userId: user }, "Is the release checklist done?", 24 * 60 + 10),
      message(
        "d00",
        { botId: "scout" },
        "Two items are left: the changelog and the screenshots.",
        24 * 60 + 9,
      ),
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
  await expect(page.locator("[data-page-header]")).toContainText("Tasks");
}

/** Artifacts open on Personal; the header's menu picks the team. */
async function teamScope(page: Page, label: "Artifacts") {
  await page.getByRole("button", { name: `${label}: Personal` }).click();
  await page.getByRole("menuitemradio", { name: /Northwind/ }).click();
}

test("design system latest capture: Tasks", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "tasks");
  test.setTimeout(5 * 60_000);
  mkdirSync(shots, { recursive: true });
  const sessions = [
    ["Website", "question"],
    ["Desktop", "Please approve the test command"],
    ["Docs", "Tidy the release notes"],
    ["Changelog", "Draft the changelog"],
    ["Site", "hold this stream"],
  ] as const;
  const dirs = await Promise.all(
    sessions.map(() => mkdtemp(join(tmpdir(), "concors-design-system-tasks-"))),
  );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tasks = page.locator("[data-team-page]");
  try {
    await prepare(page);
    await page.goto("/");
    for (const [index, [name, text]] of sessions.entries()) {
      const dir = dirs[index];
      if (!dir) throw new Error("A folder for each session");
      await seedProject(page, name, dir, { initialPane: "default" });
      await chooseProvider(page);
      await page.getByRole("textbox", { name: "Message Codex" }).fill(text);
      await button("Send message").click();
      if (index < 2) await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
      else await expect(page.getByRole("log").last()).toContainText("Hello from");
    }
    await openTasks(page);
    // One finished session read, one still to review.
    const review = tasks.getByRole("region", { name: "Ready for review", exact: true });
    await review
      .locator("[data-session-card]")
      .filter({ hasText: "Docs" })
      .getByRole("button", { name: "Open chat" })
      .click();
    await expect(page.getByRole("dialog").getByRole("log")).toContainText("Hello from");
    await button("Close task").click();
    await expect(tasks.getByRole("region", { name: "Done", exact: true })).toContainText("Docs");
    for (const theme of themes) {
      await inTheme(page, theme);
      await openTasks(page);
      await button("Board").click();
      await expect(tasks.getByRole("region", { name: "Working", exact: true })).toContainText(
        "Site",
      );
      await take(page, `02-tasks-board-${theme}`);
      await button("List").click();
      await take(page, `03-tasks-list-${theme}`);
      await button("Board").click();
      // The review queue: the requests that need the person, one at a time.
      await tasks
        .getByRole("region", { name: "Needs you", exact: true })
        .getByRole("button")
        .filter({ hasText: "Desktop" })
        .first()
        .click();
      await expect(page.getByRole("dialog")).toContainText("1 of 2");
      await take(page, `39-tasks-review-queue-${theme}`);
      await button("Close task").click();
    }
    // Four columns share a 1280 window too.
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of themes) {
      await inTheme(page, theme);
      await openTasks(page);
      await take(page, `02-tasks-board-1280x800-${theme}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  } finally {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  }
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
      // Artifacts opens on Personal: the header's Personal and Team switch (Tasks has none now that
      // it shows this machine's coding sessions).
      await sidebar.getByRole("button", { name: "Artifacts", exact: true }).click();
      await expect(page.getByRole("button", { name: "Artifacts: Personal" })).toBeVisible();
      await take(page, `34-personal-team-switch-${theme}`);
      // The header dropdown, open.
      await page.getByRole("button", { name: "Artifacts: Personal" }).click();
      await expect(page.getByRole("menuitemradio", { name: /Northwind/ })).toBeVisible();
      await take(page, `33-header-dropdowns-${theme}`);
      await page.keyboard.press("Escape");
      // A select, open: a shortcut's scope in the shortcut editor.
      await openSettingsPage(page, "Shortcuts");
      await page
        .getByRole("button", { name: /^Edit .* shortcuts$/ })
        .first()
        .click();
      await page.getByRole("combobox", { name: "Shortcut 1 scope", exact: true }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await take(page, `36-select-open-${theme}`);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("listbox")).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.goto("/?view=teams");
      await page.getByRole("navigation", { name: "Primary" }).waitFor();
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
    // The Agent header floats at the panel's top, 12 below it; the header row is in the band.
    const panel = page.locator("[data-team-conversation]");
    const floating = page.locator("[data-floating-agent-header]");
    const avatarTop = async () =>
      (await floating.locator("[data-bot-avatar]").first().boundingBox())?.y ?? 0;
    const panelTop = (await panel.boundingBox())?.y ?? 0;
    expect(Math.round((await avatarTop()) - panelTop)).toBe(12);
    await expect(floating).not.toHaveAttribute("data-below-row");
    await take(page, `37-bot-bubbles-${theme}`);
    // Your last message hovered: its toolbar (the time, then the actions) floats over its edge.
    await page.getByText("Can you ask Ana to look at it today?").hover();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shots, `37-bot-bubbles-hover-${theme}.png`) });
    // The start of the conversation: yesterday's stretch, then today's, each under its divider.
    await page.mouse.move(1430, 890);
    await page
      .getByRole("log", { name: "Conversation" })
      .evaluate((log) => log.scrollTo({ top: 0 }));
    await expect(page.locator("[data-time-divider]")).toHaveCount(2);
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(shots, `40-time-dividers-${theme}.png`) });
    // A phone's width: the same bubbles, the whole row wide.
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByText("She usually replies within the hour.")).toBeVisible();
    await characters(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(shots, `38-bot-bubbles-phone-${theme}.png`) });
    // A 320 pane, the narrowest: the avatar stays 12 below the panel's top.
    const width = (await panel.boundingBox())?.width ?? 0;
    await page.setViewportSize({ width: 390 - Math.round(width - 320), height: 844 });
    expect(Math.round((await panel.boundingBox())?.width ?? 0)).toBe(320);
    await expect(floating).not.toHaveAttribute("data-below-row");
    expect(Math.round((await avatarTop()) - ((await panel.boundingBox())?.y ?? 0))).toBe(12);
    await characters(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path: join(shots, `41-agent-header-narrow-${theme}.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  }
});

/** Storybook must be running (`pnpm storybook`); DS_STORYBOOK points at another address. */
test("design system latest capture: fields", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "fields");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const storybook = process.env["DS_STORYBOOK"] ?? "http://localhost:6006";
  for (const theme of themes) {
    await page.setViewportSize({ width: 1000, height: 1000 });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.goto(
      `${storybook}/iframe.html?id=ui-fields--states&viewMode=story&globals=theme:${theme}`,
    );
    const field = page.getByRole("textbox", { name: "Rest on Card" });
    await expect(field).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    const edge = () => field.evaluate((element) => getComputedStyle(element).borderTopColor);
    const token = (name: string) =>
      page.evaluate((variable) => {
        const probe = document.createElement("span");
        probe.style.color = `var(${variable})`;
        document.body.append(probe);
        const computed = getComputedStyle(probe).color;
        probe.remove();
        return computed;
      }, name);
    // The story's own click focus ends before the real pointer takes over.
    await page.waitForTimeout(1_000);
    await page.mouse.move(0, 0);
    await expect.poll(edge).toBe(await token("--ds-border-default"));
    await field.hover();
    await expect.poll(edge).toBe(await token("--ds-border-hover"));
    await field.click();
    await expect.poll(edge).toBe(await token("--ds-focus-ring"));
    await field.blur();
    await page.mouse.move(0, 0);
    await expect.poll(edge).toBe(await token("--ds-border-default"));
    await page.screenshot({ path: join(shots, `42-fields-${theme}.png`) });
  }
});

/** A personal space of their own, so New bot offers a personal one. */
async function personalSpace(page: Page) {
  await page.route("**/api/v1/team/personal", (route) =>
    route.fulfill({
      json: {
        members: [members[0]],
        rooms: [],
        bots: [],
        tasks: [],
        pulls: [],
        actions: [],
        invites: [],
        artifacts: [],
      },
    }),
  );
  await page.route("**/api/v1/team/", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          json: {
            personalSpaceId: "personal",
            teams: [team],
            invitations: [],
            models: ["openai/gpt-5"],
            turnReserve: 250000,
            micros: 18_400_000,
            spent: 6_250_000,
            held: 250_000,
            ledger: [],
          },
        })
      : route.fallback(),
  );
}

test("design system latest capture: New personal bot", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "fields");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  await prepare(page);
  await personalSpace(page);
  await page.goto("/?view=teams");
  for (const theme of themes) {
    await inTheme(page, theme);
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    await page.getByRole("menuitem", { name: "Personal bot", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "New personal bot" })).toBeVisible();
    await dialog.getByText("Concors Managed", { exact: true }).click();
    const name = dialog.getByRole("textbox", { name: "Bot name", exact: true });
    const duties = dialog.getByRole("textbox", { name: "Responsibilities", exact: true });
    const shot = async (state: string) => {
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(400);
      await dialog.screenshot({ path: join(shots, `43-new-personal-bot-${state}-${theme}.png`) });
    };
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await shot("rest");
    await name.click();
    await name.pressSequentially("scribe");
    await expect(name).toHaveValue("scribe");
    await shot("typing");
    // Submitted empty: the browser's words inline, on the first failing field only, and focus.
    await name.fill("");
    await dialog.getByRole("button", { name: "Create bot", exact: true }).click();
    const wording = await name.evaluate((input: HTMLInputElement) => input.validationMessage);
    expect(wording).not.toBe("");
    await expect(dialog.getByText(wording, { exact: true })).toBeVisible();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toBeFocused();
    await expect(duties).not.toHaveAttribute("aria-invalid", "true");
    // The field beside it stays in line.
    const role = await dialog.getByRole("textbox", { name: "Role", exact: true }).boundingBox();
    expect((await name.boundingBox())?.y).toBe(role?.y);
    await shot("error");
    // A name in the wrong format keeps its hint; typing clears the message.
    await name.fill("1st");
    await expect(dialog.getByText(wording, { exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Create bot", exact: true }).click();
    await expect(dialog.getByText(/Start with a letter/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
});

test("design system latest capture: the pane menu and split panes", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "panes");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-panes-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    const menu = page.getByRole("menu");
    const actions = page.getByRole("button", { name: "Pane actions", exact: true });
    const handle = page.getByRole("separator", { name: "Resize split" });
    for (const theme of themes) {
      await inTheme(page, theme);
      await actions.first().click();
      await expect(menu).toBeVisible();
      // One line above each group, none doubled, at an end or inside Pane profile.
      await expect(menu.getByRole("separator")).toHaveCount(2);
      await page.waitForTimeout(400);
      await take(page, `44-pane-menu-${theme}`);
      await page.keyboard.press("Escape");
      for (const [item, state] of [
        ["Split horizontally", "side-by-side"],
        ["Split vertically", "stacked"],
      ] as const) {
        await actions.first().click();
        await page.getByRole("menuitem", { name: item }).click();
        await expect(handle).toHaveCount(1);
        const workspace = page.getByTestId("pane-workspace");
        const [line, area] = [await handle.boundingBox(), await workspace.boundingBox()];
        if (!line || !area) throw new Error("No split to measure");
        const side = state === "side-by-side";
        // The line runs the whole panel, edge to edge (its 1px border aside).
        const panel = await page.locator(".workspace-surface").boundingBox();
        if (side) {
          expect(line.y).toBe((panel?.y ?? 0) + 1);
          expect(line.y + line.height).toBe((panel?.y ?? 0) + (panel?.height ?? 0) - 1);
        }
        expect(side ? line.height : line.width).toBe(side ? area.height : area.width);
        if (side) {
          const tops = await page.locator("[data-pane-id] > header").evaluateAll((headers) =>
            headers.map((header) => {
              const box = header.getBoundingClientRect();
              return [box.top, box.height];
            }),
          );
          expect(tops).toHaveLength(2);
          expect(tops[0]).toEqual(tops[1]);
        }
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await take(page, `45-split-panes-${state}-${theme}`);
        // Four pixels beside the line is still the handle.
        const at = { x: line.x + line.width / 2, y: line.y + line.height / 2 };
        await page.mouse.move(at.x + (side ? 4 : 0), at.y + (side ? 0 : 4));
        await expect
          .poll(() => handle.evaluate((element) => getComputedStyle(element, "::after").opacity))
          .toBe("1");
        await page.screenshot({ path: join(shots, `45-split-panes-${state}-hover-${theme}.png`) });
        await page.getByRole("button", { name: "Close pane", exact: true }).last().click();
        await expect(handle).toHaveCount(0);
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: tabs in the window band", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "tabs");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-tabs-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    const tabs = page.locator("[data-window-band] [data-tab-id]");
    for (const count of [2, 3]) {
      await page.getByRole("button", { name: "New tab", exact: true }).click();
      await expect(tabs).toHaveCount(count);
      await chooseProvider(page);
    }
    for (const theme of themes) {
      await inTheme(page, theme);
      await expect(tabs).toHaveCount(3);
      const [band, panel, first, pane] = await Promise.all([
        page.locator("[data-window-band]").boundingBox(),
        page.locator(".workspace-surface").boundingBox(),
        tabs.first().boundingBox(),
        page.locator("[data-pane-id] > header").last().boundingBox(),
      ]);
      if (!band || !panel || !first || !pane) throw new Error("The band has no box");
      // The tabs start at the panel's left edge, 28 tall; the panel, and its pane headers, start
      // where the band ends.
      expect([first.x, first.height]).toEqual([panel.x, 28]);
      expect(panel.y).toBe(band.y + band.height);
      expect(pane.y).toBe(panel.y + 1);
      await take(page, `46-tabs-in-band-${theme}`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/** A composer's gaps to its ink are even, with at least 8 between the text's ink and the tools'. */
async function expectEvenGaps(form: Locator, height: number) {
  await expect
    .poll(async () => {
      const gaps = await inkGaps(form);
      const sides = [gaps.top, gaps.text, gaps.glyph, gaps.bottom];
      const even =
        Math.max(...sides) - Math.min(...sides) <= 1 &&
        Math.abs(gaps.sendRight - gaps.sendBottom) <= 0.5;
      return even && gaps.between >= 8 && gaps.height === height ? "even" : gaps;
    })
    .toBe("even");
}

/** Draws a composer's measured gaps over it, each with its size, for the evidence only. */
async function drawGaps(form: Locator) {
  const gaps = await inkGaps(form);
  await form.evaluate((element, gaps) => {
    const box = element.getBoundingClientRect();
    const drawing = document.createElement("div");
    drawing.dataset["drawnGaps"] = "";
    drawing.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:9999";
    const ink = "#f0357b";
    const bar = (left: number, top: number, width: number, height: number) => {
      const el = document.createElement("i");
      el.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;background:${ink};opacity:.45`;
      drawing.append(el);
    };
    const label = (text: string, left: number, top: number) => {
      const el = document.createElement("b");
      el.textContent = text;
      el.style.cssText = `position:absolute;left:${left}px;top:${top}px;font:600 10px/12px ui-monospace,monospace;color:${ink};white-space:nowrap`;
      drawing.append(el);
    };
    const middle = box.left + box.width / 2;
    bar(middle - 60, box.top, 120, gaps.top);
    label(`top ${gaps.top}`, middle - 22, box.top + gaps.top + 2);
    bar(box.left, box.top + gaps.top, gaps.text, 10);
    label(`text ${gaps.text}`, box.left - 4, box.top - 14);
    // The lowest row of the tools' ink, right across them, down to the edge.
    const lowest = box.bottom - gaps.bottom;
    bar(box.left + 24, lowest, box.width - 90, gaps.bottom);
    label(`bottom ${gaps.bottom}`, middle - 28, box.bottom + 2);
    bar(box.left, lowest - 14, gaps.glyph, 14);
    label(`glyph ${gaps.glyph}`, box.left - 4, box.bottom + 2);
    const send = box.right - gaps.sendRight;
    bar(send, box.bottom - gaps.sendBottom - 28, gaps.sendRight, 28);
    label(`send right ${gaps.sendRight}`, box.right - 74, box.top - 14);
    bar(send - 28, box.bottom - gaps.sendBottom, 28, gaps.sendBottom);
    label(`send bottom ${gaps.sendBottom}`, box.right - 96, box.bottom + 2);
    document.body.append(drawing);
  }, gaps);
}

test.describe("at device scale 2", () => {
  test.use({ deviceScaleFactor: 2 });
  test("design system latest capture: composers", async ({ page }) => {
    test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "composer");
    test.setTimeout(4 * 60_000);
    mkdirSync(shots, { recursive: true });
    const root = await mkdtemp(join(tmpdir(), "concors-design-system-composer-"));
    const shot = async (name: string, boxes: Locator[]) => {
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(400);
      await takeArea(page, name, await Promise.all(boxes.map((box) => box.boundingBox())), 24);
    };
    try {
      await prepare(page);
      await page.goto("/");
      await seedProject(page, "app", root, { initialPane: "default" });
      await chooseProvider(page);
      const agent = page.locator("form.agent-composer-form");
      const notice = page.locator(".account-prompt");
      const sidebar = page.getByRole("navigation", { name: "Primary" });
      for (const theme of themes) {
        await page.goto("/?view=workspaces");
        // A dismissed notice stays away; each theme starts with it again.
        await page.evaluate(() => {
          for (const store of [localStorage, sessionStorage])
            for (const key of Object.keys(store)) if (/account/i.test(key)) store.removeItem(key);
        });
        await inTheme(page, theme);
        const input = page.getByRole("textbox", { name: "Message Codex" });
        await expect(input).toBeEnabled();
        // The start screen, under the ChatGPT notice: one width, one inner padding.
        await expect(notice).toBeVisible();
        await expectEvenGaps(agent, 99);
        const [over, under] = [await notice.boundingBox(), await agent.boundingBox()];
        expect([over?.x, over?.width]).toEqual([under?.x, under?.width]);
        expect(
          await notice.evaluate((element) => {
            const style = getComputedStyle(element);
            return parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth);
          }),
        ).toBe(15);
        await shot(`47-composer-chatgpt-notice-${theme}`, [notice, agent]);
        await notice.getByRole("button", { name: "Dismiss account connection" }).click();
        await expect(notice).toHaveCount(0);
        await shot(`47-composer-empty-${theme}`, [agent]);
        const key = agent.getByRole("button", { name: "Billing: API key" });
        await expect(key).toHaveCSS("height", "20px");
        await shot(`55-api-key-pill-${theme}`, [key]);
        await drawGaps(agent);
        await shot(`54-composer-gaps-${theme}`, [agent]);
        await page.locator("[data-drawn-gaps]").evaluate((drawing) => drawing.remove());
        await input.fill("Tidy the release notes, then draft the changelog from the merged work.");
        await shot(`47-composer-with-text-${theme}`, [agent]);
        await input.fill("");
        // A bot's direct message: what its replies can draw on sits before the microphone.
        await page.goto("/?view=teams");
        await sidebar.getByRole("button", { name: "scout", exact: true }).click();
        const team = page.locator("[data-team-composer]");
        const usage = team.getByRole("button", { name: "View bot usage" });
        await expect(usage).toContainText("$18.40 available $0.25 hold");
        await expectEvenGaps(team, 99);
        const mic = await team.getByRole("button", { name: "Start dictation" }).boundingBox();
        const group = await usage.boundingBox();
        expect((mic?.x ?? 0) - (group?.x ?? 0) - (group?.width ?? 0)).toBeGreaterThanOrEqual(0);
        await shot(`47-composer-usage-${theme}`, [team]);
        // A channel: the same box, until "Aa" shows its formatting row.
        await sidebar.getByRole("button", { name: "design", exact: true }).click();
        const formatting = team.getByRole("toolbar", { name: "Formatting" });
        const toggle = team.getByRole("button", { name: "Toggle formatting" });
        await expect(team).toBeVisible();
        await expect(formatting).toHaveCount(0);
        await expect(toggle).toHaveAttribute("aria-pressed", "false");
        await expectEvenGaps(team, 99);
        await shot(`47-composer-channel-${theme}`, [team]);
        await toggle.click();
        await expect(formatting).toBeVisible();
        await expect(toggle).toHaveAttribute("aria-pressed", "true");
        await shot(`47-composer-channel-formatting-${theme}`, [team]);
        await toggle.click();
      }
      // The usage group still opens Usage.
      await sidebar.getByRole("button", { name: "scout", exact: true }).click();
      await page.getByRole("button", { name: "View bot usage" }).click();
      await expect(page.getByRole("button", { name: "Back to app" })).toBeVisible();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

/** The size each of `icons` is drawn at, apart from the zoom a menu opens with. */
const glyphSizes = (icons: Locator) =>
  icons.evaluateAll((all) =>
    all.map((icon) => {
      const style = getComputedStyle(icon);
      return [style.width, style.height];
    }),
  );

test("design system latest capture: provider marks", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "marks");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-marks-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    const menu = page.getByRole("menu");
    const panes = page.locator("[data-pane-id]").filter({ visible: true });
    const chips = panes.first().locator('[aria-label="Start with"]');
    const words = chips.locator("[data-start-label]");
    for (const theme of themes) {
      await inTheme(page, theme);
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await expect(menu).toBeVisible();
      for (const size of await glyphSizes(menu.getByRole("menuitem").locator("> svg")))
        expect(size).toEqual(["16px", "16px"]);
      await page.waitForTimeout(400);
      await take(page, `50-provider-marks-new-tab-menu-${theme}`);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);

      await expect(chips).toBeVisible();
      expect(
        await chips
          .getByRole("button")
          .first()
          .evaluate((chip) => (chip as HTMLElement).offsetHeight),
      ).toBe(28);
      for (const size of await glyphSizes(chips.locator("svg")))
        expect(size).toEqual(["16px", "16px"]);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await take(page, `50-provider-marks-quick-start-wide-${theme}`);

      await panes.first().getByRole("button", { name: "Pane actions", exact: true }).click();
      await expect(menu).toBeVisible();
      for (const size of await glyphSizes(
        menu.getByRole("menuitemradio").locator("> svg:not(.lucide-check)"),
      ))
        expect(size).toEqual(["16px", "16px"]);
      await page.waitForTimeout(400);
      await take(page, `50-provider-marks-pane-menu-${theme}`);
      await page.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();

      const handle = page.getByRole("separator", { name: "Resize split" });
      await expect(panes).toHaveCount(2);
      await expect(handle).toHaveAttribute("aria-disabled", "false");
      const asMarks = () => words.first().evaluate((word) => word.clientWidth <= 1);
      for (let step = 0; step < 6 && !(await asMarks()); step++) {
        await handle.press("ArrowLeft");
        await page.waitForTimeout(250);
      }
      expect(await asMarks()).toBe(true);
      await expect(chips).toBeVisible();
      for (const size of await glyphSizes(chips.locator("svg")))
        expect(size).toEqual(["16px", "16px"]);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await take(page, `50-provider-marks-quick-start-narrow-${theme}`);
      await panes.last().getByRole("button", { name: "Close pane", exact: true }).click();
      await expect(panes).toHaveCount(1);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: a steady split", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "split");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-steady-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("Write a haiku");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("log", { name: "Chat timeline" })).toContainText("haiku");
    const panes = page.locator("[data-pane-id]").filter({ visible: true });
    for (const theme of themes) {
      await inTheme(page, theme);
      await take(page, `51-split-steady-before-${theme}`);
      const first = await panes.first().elementHandle();
      await panes.first().getByRole("button", { name: "Pane actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();
      await expect(panes).toHaveCount(2);
      // The pane that was there is still the same element, not drawn again.
      expect(await first?.evaluate((pane) => pane.isConnected)).toBe(true);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await take(page, `51-split-steady-after-${theme}`);
      await panes.last().getByRole("button", { name: "Close pane", exact: true }).click();
      await expect(panes).toHaveCount(1);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: the activity row", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "activity");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-activity-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    const input = page.getByRole("textbox", { name: "Message Codex" });
    const send = page.getByRole("button", { name: "Send message", exact: true });
    await input.fill("primitive-tool-run");
    await send.click();
    await expect(page.getByRole("button", { name: "Used 4 tools" })).toBeVisible();
    await input.fill("primitive-activity-recovery");
    await send.click();
    await page.getByRole("button", { name: "Allow once", exact: true }).click();
    await expect(page.getByText("The retry passed.")).toBeVisible();
    const activity = page.getByRole("article", { name: "Turn activity", exact: true });
    const rows = activity.locator("> div:first-child > button");
    for (const theme of themes) {
      await inTheme(page, theme);
      await expect(rows).toHaveCount(2);
      for (const row of await rows.all()) await expect(row).toHaveCSS("font-size", "12px");
      await take(page, `52-activity-row-closed-${theme}`);
      for (const row of await rows.all()) await row.click();
      await openStepRuns(activity.last());
      await page.waitForTimeout(400);
      for (const call of await activity.getByRole("article", { name: "Tool call" }).all())
        await expect(call).toHaveCSS("font-size", "12px");
      await take(page, `52-activity-row-open-${theme}`);
      for (const row of await rows.all()) await row.click();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/** A personal bot's work as quiet folds, and a reply's toolbar under the pointer. */
async function personalBotWork(page: Page, theme: string) {
  const prompt = page.getByPlaceholder("Message @chief");
  const folds = page.getByRole("button", { name: "Used 4 tools" });
  const before = await folds.count();
  await prompt.fill("primitive-tool-run");
  await prompt.press("Enter");
  await expect(folds).toHaveCount(before + 1);
  await expect(page.getByLabel("Agent status: Working")).toHaveCount(0);
  await folds.last().click();
  await page.locator("[data-bot-bubble]").last().hover();
  await page.waitForTimeout(400);
  await take(page, `57-personal-bot-work-${theme}`);
  await page.mouse.move(5, 5);
}

test("design system latest capture: page headers in the window band", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "headers");
  test.setTimeout(5 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-headers-"));
  try {
    await prepare(page);
    await personalSpace(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const band = page.locator("[data-window-band]");
    const row = band.locator("[data-page-header]");
    const panel = page.locator(".workspace-surface");
    // A bot on this machine, with a conversation long enough to scroll under its avatar.
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    await page.getByRole("menuitem", { name: "Personal bot", exact: true }).click();
    await page.getByLabel("Bot name").fill("chief");
    await page.getByLabel("Responsibilities", { exact: true }).fill("Keep the plan current.");
    await page.getByRole("combobox", { name: "Agent", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
    await page.getByRole("button", { name: "Create bot", exact: true }).click();
    await expect(row).toContainText("Your agent");
    await characters(page);
    await page.waitForTimeout(600);
    for (const theme of themes) {
      await inTheme(page, theme);
      await sidebar.getByRole("button", { name: "chief", exact: true }).click();
      await characters(page);
      await take(page, `49-header-in-band-personal-bot-new-${theme}`);
    }
    const prompt = page.getByPlaceholder("Message @chief");
    for (const [turn, text] of [
      "What is left before the release?",
      "Draft the announcement.",
      "Shorten it to three lines.",
      "Who still has to review it?",
      "Thanks, send me the final text.",
      "And a summary for the team.",
    ].entries()) {
      await prompt.fill(text);
      await prompt.press("Enter");
      await expect(page.getByText("Hello from Codex", { exact: true })).toHaveCount(turn + 1);
      await expect(page.getByLabel("Agent status: Working")).toHaveCount(0);
    }
    const level = async (title: string) => {
      const heading = band.locator("[data-page-title], h1:not(.sr-only)").first();
      await expect(heading).toHaveText(title);
      const [box, surface] = await Promise.all([heading.boundingBox(), panel.boundingBox()]);
      const bar = await band.boundingBox();
      if (!box || !surface || !bar) throw new Error("No header to measure");
      expect(bar.y + bar.height).toBe(surface.y);
      return Math.round(box.x - surface.x);
    };
    for (const theme of themes) {
      await inTheme(page, theme);
      await sidebar.getByRole("button", { name: "chief", exact: true }).click();
      expect(await level("chief")).toBe(0);
      const floating = page.locator("[data-floating-agent-header] [data-bot-avatar]");
      const top = (await floating.boundingBox())?.y ?? 0;
      expect(Math.round(top - ((await panel.boundingBox())?.y ?? 0))).toBe(12);
      await characters(page);
      await take(page, `49-header-in-band-personal-bot-${theme}`);
      await personalBotWork(page, theme);
      await sidebar.getByRole("button", { name: "scout", exact: true }).click();
      expect(await level("scout")).toBe(0);
      await characters(page);
      await take(page, `49-header-in-band-team-bot-${theme}`);
      await sidebar.getByRole("button", { name: "design", exact: true }).click();
      await level("design");
      await take(page, `49-header-in-band-channel-${theme}`);
      await openTasks(page);
      await level("Tasks");
      await take(page, `49-header-in-band-tasks-${theme}`);
      await page.getByRole("button", { name: /^Account: / }).click();
      await page.getByRole("menuitem", { name: "Team settings", exact: true }).click();
      const settings = page.getByRole("navigation", { name: "Settings" });
      await settings.getByRole("button", { name: "MCP servers", exact: true }).click();
      expect(await level("MCP servers")).toBe(0);
      await take(page, `49-header-in-band-settings-${theme}`);
      for (const name of ["Schedules", "Webhooks"]) {
        await settings.getByRole("button", { name, exact: true }).click();
        expect(await level(name)).toBe(0);
        await take(page, `49-header-in-band-${name.toLowerCase()}-${theme}`);
      }
      await settings.getByRole("button", { name: "Back to app", exact: true }).click();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: sidebar cards", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "cards");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-cards-"));
  try {
    // A guest, who meets two cards; the window is short enough for the rows to run under them.
    await page.setViewportSize({ width: 1280, height: 760 });
    await skipSetup(page);
    await page.route("**/api/**", (route) =>
      route.fulfill({ status: 401, json: { message: "Authentication required" } }),
    );
    await page.goto("/");
    for (const name of [
      "Website",
      "Billing",
      "Release notes",
      "Mobile app",
      "Design tokens",
      "Docs",
      "Search",
      "Analytics",
    ]) {
      const directory = join(root, name);
      mkdirSync(directory);
      await seedProject(page, name, directory);
    }
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const list = sidebar.locator("[data-sidebar-list]");
    const cards = sidebar.locator('[data-slot="sidebar-card"]');
    for (const theme of themes) {
      await inTheme(page, theme);
      await expect(cards).toHaveCount(2);
      // The blur is part of the fade, so motion stays on.
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
      const selected = sidebar.locator(".ds-row-selected").last();
      for (const [name, under] of [
        // The selected row right under the first card; halfway into the fade, across where it starts
        // (an earlier row: the last has nothing after it to fade for); with its top where the cards
        // begin; and the list's end.
        ["58-sidebar-cards", 36],
        ["58-sidebar-cards-fade", -50],
        ["58-sidebar-cards-fade-edge", 0],
        ["58-sidebar-cards-end", null],
      ] as const) {
        const rows = sidebar.getByRole("button", { name: /^Terminal/ });
        await rows.nth((await rows.count()) - (name === "58-sidebar-cards-fade" ? 4 : 1)).click();
        const [row, card] = [await selected.boundingBox(), await cards.first().boundingBox()];
        const by = under === null ? 10_000 : (row?.y ?? 0) - (card?.y ?? 0) - under;
        await list.evaluate((node, by) => (node.scrollTop += by), by);
        await page.mouse.move(1270, 750);
        await page.waitForTimeout(500);
        await page.screenshot({
          path: join(shots, `${name}-${theme}.png`),
          clip: { x: 0, y: 0, width: 480, height: 760 },
        });
      }
      await page.getByRole("button", { name: "Using this computer without an account" }).click();
      await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
      await page
        .getByRole("navigation", { name: "Settings" })
        .getByRole("button", { name: "Account", exact: true })
        .click();
      await page.mouse.move(1270, 750);
      await page.waitForTimeout(500);
      await page.screenshot({ path: join(shots, `60-settings-account-${theme}.png`) });
      await page.getByRole("button", { name: "Back to app", exact: true }).click();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: the top edge of bot conversations", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "edge");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  await prepare(page);
  await personalSpace(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  const panel = page.locator(".workspace-surface");
  await button("New bot").click();
  await page.getByRole("menuitem", { name: "Personal bot", exact: true }).click();
  await page.getByLabel("Bot name").fill("edge");
  await page.getByLabel("Responsibilities", { exact: true }).fill("Keep the plan current.");
  await page.getByRole("combobox", { name: "Agent", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Codex", exact: true }).click();
  await button("Create bot").click();
  const prompt = page.getByPlaceholder("Message @edge");
  for (const turn of [1, 2, 3, 4]) {
    await prompt.fill(
      Array.from({ length: 12 }, (_, line) => `Line ${line + 1} of the plan to check`).join("\n"),
    );
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(page.getByText("Hello from Codex", { exact: true })).toHaveCount(turn);
    await expect(page.getByLabel("Agent status: Working")).toHaveCount(0);
  }
  for (const theme of themes) {
    for (const [bot, name] of [
      ["edge", "personal-bot"],
      ["scout", "team-bot"],
    ] as const) {
      await sidebar.getByRole("button", { name: bot, exact: true }).click();
      await characters(page);
      // The blur is part of it, so motion stays on.
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
      const log = panel.getByRole("log");
      // Your last bubble but one runs under the top edge.
      await log.evaluate((element) => {
        const own = [...element.querySelectorAll("[data-own-bubble]")];
        const bubble = own.filter((item) => item.clientHeight > 60).at(-1) ?? own.at(-1);
        if (!bubble) throw new Error("No message to scroll to");
        const by = bubble.getBoundingClientRect().top - element.getBoundingClientRect().top;
        element.scrollBy({ top: by + 24, behavior: "instant" });
      });
      await page.waitForTimeout(700);
      // The log and its blur start on the panel's very edge, with no line of its own above them.
      const top = (await panel.boundingBox())?.y;
      expect((await log.boundingBox())?.y).toBe(top);
      expect((await panel.locator('[data-edge-blur="start"]').boundingBox())?.y).toBe(top);
      await page.screenshot({
        path: join(shots, `59-bot-top-edge-${name}-${theme}.png`),
        clip: { x: 216, y: 0, width: 1224, height: 360 },
      });
      const rail = page.getByRole("navigation", { name: "Your messages" });
      if (bot === "edge") {
        // The dashes beside your messages, the second one hovered.
        await rail.getByRole("button").nth(1).hover();
        await page.waitForTimeout(500);
        await page.screenshot({
          path: join(shots, `61-message-rail-${theme}.png`),
          clip: { x: 216, y: 240, width: 620, height: 320 },
        });
        await page.mouse.move(1430, 890);
        await page.waitForTimeout(400);
      }
      // Without the blur, the plain fade starts at the same edge.
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.waitForTimeout(400);
      await page.screenshot({
        path: join(shots, `59-bot-top-edge-${name}-reduced-${theme}.png`),
        clip: { x: 216, y: 0, width: 1224, height: 360 },
      });
    }
  }
  await sidebar.getByRole("button", { name: "edge", exact: true }).click();
  await button("Bot settings").click();
  await button("Remove bot").click();
  await button("Remove bot").click();
});

/** Edge fades up close: the stories (both lengths, both edges, the fallback), then real places. */
test("design system latest capture: edge fades in the app", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "fades");
  test.setTimeout(4 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-fades-"));
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    const input = page.getByRole("textbox", { name: "Message Codex" }).filter({ visible: true });
    const log = page.getByRole("log", { name: "Chat timeline" }).filter({ visible: true });
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    for (const turn of [1, 2, 3]) {
      await input.fill(
        Array.from({ length: 14 }, (_, line) => `Line ${line + 1} of message ${turn}`).join("\n"),
      );
      await page.getByRole("button", { name: "Send message", exact: true }).click();
      await expect(log.getByText("Hello from Codex", { exact: true })).toHaveCount(turn);
    }
    for (let tab = 0; tab < 9; tab++)
      await page.getByRole("button", { name: "New tab", exact: true }).click();
    const strip = page.locator("[data-workspace-tab-row] .tab-strip");
    for (const theme of themes) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "no-preference" });
      await page.locator("[data-window-band] [data-tab-id]").nth(1).click();
      await expect(log).toBeVisible();
      await log.hover();
      await page.mouse.wheel(0, -260);
      await strip.evaluate((node) => (node.scrollLeft = 140));
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: join(shots, `62-edge-fade-places-chat-${theme}.png`) });
      await page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: "Search", exact: true })
        .click();
      const palette = page.getByRole("dialog", { name: "Search", exact: true });
      const list = palette.locator("[data-slot=command-list]");
      await expect(list).toBeVisible();
      await list.evaluate((node) => (node.scrollTop = 90));
      await page.waitForTimeout(500);
      await takeArea(page, `62-edge-fade-places-palette-${theme}`, [await palette.boundingBox()]);
      await page.keyboard.press("Escape");
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: the provider badge", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "badge");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-badge-"));
  // A newer Codex CLI is out: the fixture daemon's providers never say so themselves.
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      const message: unknown = JSON.parse(String(raw), (key, value: unknown) =>
        key === "providers" && Array.isArray(value)
          ? value.map((row: { id?: string; models?: unknown }) =>
              row.id === "codex" && row.models
                ? {
                    ...row,
                    version: { installed: "0.154.0", latest: "0.156.0", updateAvailable: true },
                  }
                : row,
            )
          : value,
      );
      socket.send(JSON.stringify(message));
    });
  });
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    const newChat = async () => {
      await page.getByRole("button", { name: "New tab", exact: true }).click();
      await chooseProvider(page);
      return page.getByRole("textbox", { name: "Message Codex" }).filter({ visible: true });
    };
    // One chat waits for an answer, in a tab behind the new one.
    await (await newChat()).fill("question");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const waiting = page.locator("[data-window-band] [data-tab-id]").nth(1);
    await expect(waiting.locator("[data-icon-badge] > .bg-attention-mark")).toBeVisible();
    await newChat();
    const picker = page
      .getByRole("button", { name: "Agent and model", exact: true })
      .filter({ visible: true });
    for (const theme of themes) {
      await inTheme(page, theme);
      await expect(picker).toHaveAttribute("aria-description", "Codex 0.156.0 available");
      await expect(picker.locator("[data-icon-badge] > .bg-status-success-mark")).toBeVisible();
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(400);
      await takeArea(
        page,
        `53-provider-badge-${theme}`,
        [await page.locator("form.agent-composer-form").filter({ visible: true }).boundingBox()],
        24,
      );
      await takeArea(
        page,
        `53-provider-badge-tabs-${theme}`,
        [await page.locator("[data-workspace-tab-row] .tab-strip").boundingBox()],
        12,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("design system latest capture: current and older models", async ({ page }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "models");
  test.setTimeout(3 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-models-"));
  // The fixture daemon has one model; a real provider lists its older ones too.
  const more = [
    ["gpt-5.5", "GPT-5.5"],
    ["gpt-5.5-mini", "GPT-5.5 Mini"],
    ["gpt-5.4", "GPT-5.4"],
    ["gpt-5.4-mini", "GPT-5.4 Mini"],
    ["gpt-5.3", "GPT-5.3"],
  ];
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      const message: unknown = JSON.parse(String(raw), (key, value: unknown) => {
        if (key !== "models" || !Array.isArray(value)) return value;
        const models = value as { id: string }[];
        const fixture = models.find((model) => model.id === "fixture");
        if (!fixture) return models;
        return [
          ...models,
          ...more.map(([id, label]) => ({ ...fixture, id, label, isDefault: false })),
        ];
      });
      socket.send(JSON.stringify(message));
    });
  });
  try {
    await prepare(page);
    await page.goto("/");
    await seedProject(page, "app", root);
    await page.getByRole("button", { name: "New tab", exact: true }).click();
    await chooseProvider(page);
    for (const theme of themes) {
      await inTheme(page, theme);
      const chip = page
        .getByRole("button", { name: "Agent and model", exact: true })
        .filter({ visible: true });
      await chip.click();
      const list = page.getByRole("listbox", { name: "Models" });
      const divider = list.locator("[data-older-models]");
      await expect(divider).toHaveCount(1);
      await expect(divider).toHaveCSS("height", "1px");
      await page.waitForTimeout(400);
      const menu = page.locator("[data-radix-popper-content-wrapper]").filter({ visible: true });
      await takeArea(page, `48-model-picker-${theme}`, [await menu.boundingBox()], 24);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

/** An empty state as it should be: one line each, in the middle of its panel. */
async function checkEmpty(state: Locator, title: string | RegExp, centred: boolean) {
  // The compact one is its words alone.
  if ((await state.getAttribute("data-compact")) !== null) return expect(state).toHaveText(title);
  await expect(state.getByRole("heading")).toHaveText(title);
  const found = await state.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const tile = element.querySelector("[data-empty-tile]")?.getBoundingClientRect();
    const heading = element.querySelector("h1, h2, h3");
    const text = element.querySelector(":scope > p");
    const last = element.lastElementChild?.getBoundingClientRect();
    return {
      tile: tile && [tile.width, tile.height],
      cut: !!heading && heading.scrollWidth > heading.clientWidth,
      lines: text
        ? text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)
        : 1,
      off: tile && last ? Math.abs(tile.top - box.top - (box.bottom - last.bottom)) : null,
    };
  });
  expect(found.tile).toEqual([56, 56]);
  expect(found.cut).toBe(false);
  expect(found.lines).toBe(1);
  if (centred) expect(found.off).toBeLessThanOrEqual(1);
}

test("design system latest capture: empty states", async ({ page, context }) => {
  test.skip(process.env["DS_ONLY"] !== undefined && process.env["DS_ONLY"] !== "empty");
  test.setTimeout(8 * 60_000);
  mkdirSync(shots, { recursive: true });
  const root = await mkdtemp(join(tmpdir(), "concors-design-system-empty-"));
  const sheets = { light: [] as [string, string][], dark: [] as [string, string][] };
  try {
    await prepare(page);
    await page.route("**/api/v1/{machines,ssh-keys}**", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const path = new URL(route.request().url()).pathname;
      const headers = {
        "access-control-allow-origin": route.request().headers()["origin"] ?? "*",
        "access-control-allow-credentials": "true",
      };
      if (path.endsWith("/machines")) return route.fulfill({ headers, json: { machines: [] } });
      if (path.endsWith("/ssh-keys")) return route.fulfill({ headers, json: { sshKeys: [] } });
      return route.fallback();
    });
    await page.route("**/automations*", (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ json: { items: [], webhookBase: "https://example.com/hook/" } })
        : route.fallback(),
    );
    // A new team and a new person: nothing shared, and no bots' notes.
    view.artifacts = [];
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const click = (name: string | RegExp) =>
      page
        .getByRole("button", { name, exact: typeof name === "string" })
        .first()
        .click();
    let current: (typeof themes)[number] = "light";
    const shot = async (
      name: string,
      title: string | RegExp,
      options: { centred?: boolean; within?: Locator } = {},
    ) => {
      const within = options.within ?? page.locator(".workspace-surface");
      const state = within.locator('[data-slot="empty-state"]').filter({ visible: true }).first();
      await checkEmpty(state, title, options.centred ?? true);
      await page.mouse.move(1430, 890);
      await page.waitForTimeout(300);
      const box = await state.evaluate((element) => {
        const [tile, last] = [element.firstElementChild, element.lastElementChild];
        const [a, b] = [tile?.getBoundingClientRect(), last?.getBoundingClientRect()];
        if (!a || !b) throw new Error("Nothing to show");
        return { x: a.left + a.width / 2, y: (a.top + b.bottom) / 2 };
      });
      // The same area around each, however large its panel is.
      const image = await page.screenshot({
        clip: { x: box.x - 280, y: Math.max(0, box.y - 130), width: 560, height: 260 },
      });
      sheets[current].push([name, image.toString("base64")]);
    };
    // A machine with no workspace at all.
    for (const theme of themes) {
      current = theme;
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto("/?view=workspaces");
      await sidebar.waitFor();
      await shot("Workspaces", "Start working on this machine");
    }
    await seedProject(page, "app", root);
    for (const theme of themes) {
      current = theme;
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.goto("/?view=workspaces");
      await sidebar.waitFor();
      await openTasks(page);
      await shot("Tasks", "Start with a chat");
      await sidebar.getByRole("button", { name: "Pull requests", exact: true }).click();
      await shot("Pull requests", "No GitHub repositories yet");
      await sidebar.getByRole("button", { name: /^Artifacts/ }).click();
      await shot("Artifacts, personal", "No previews running");
      await teamScope(page, "Artifacts");
      await shot("Artifacts, team", "Nothing shared yet");
      await sidebar.getByRole("button", { name: /^leads/ }).click();
      await shot("A new channel", "This is the start of #leads");
      await click("Search conversation");
      await page
        .getByPlaceholder(/search/i)
        .last()
        .fill("zebra");
      await expect(page.getByText("No matching messages")).toBeVisible();
      await shot("Search in a conversation", "No matching messages", {
        within: page.locator("[data-team-search]"),
      });
      await click("Close search");
      for (const [name, title] of [
        ["Schedules", "No schedules yet"],
        ["Webhooks", "No webhooks yet"],
        ["Machines", /^No (cloud )?machines yet/],
        ["SSH keys", "No SSH keys yet"],
      ] as const) {
        await openSettingsPage(page, name);
        await shot(name, title, { centred: name === "Schedules" || name === "Webhooks" });
        await page.getByRole("button", { name: "Back to app", exact: true }).click();
      }
      await page.keyboard.press("ControlOrMeta+k");
      const palette = page.getByRole("dialog").last();
      await palette.getByRole("combobox").fill("zebra");
      await shot("Search", "No results", { within: palette });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await sidebar.getByRole("button", { name: "scout", exact: true }).click();
      await click("Bot model");
      const picker = page.getByRole("dialog", { name: "Choose a model" });
      await picker.getByLabel("Search models or providers").fill("zebra");
      await shot("Model picker", "No matching models", { within: picker });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await click("Bot settings");
      await page.getByRole("tab", { name: "Automations" }).click();
      const settings = page.getByRole("dialog").last();
      await shot("Bot automations", "No automations yet", { within: settings });
      await page.keyboard.press("Escape");
      await sidebar.getByRole("button", { name: "app", exact: true }).click();
      await page.getByRole("button", { name: "New tab options", exact: true }).click();
      await page.getByRole("menuitem", { name: /^Resume/ }).click();
      const chats = page.getByRole("dialog").last();
      await chats.getByLabel("Search chats").fill("zebra");
      // The CLIs' own sessions are still being listed.
      await page.waitForTimeout(1500);
      await shot("Resume a chat", "No matching chats", { within: chats });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await sidebar.getByRole("button", { name: "Pull requests", exact: true }).click();
      await click("Open folder");
      const folders = page.getByRole("dialog").last();
      await folders.getByLabel("Filter folders").fill("zebra-zebra");
      await shot("Open folder", "No matching folders", { within: folders, centred: false });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
  } finally {
    view.artifacts = artifacts;
    await rm(root, { recursive: true, force: true });
  }
  const sheet = await context.newPage();
  for (const theme of themes) {
    const [ink, paper] = theme === "light" ? ["#111", "#c9cacd"] : ["#eee", "#000"];
    await sheet.setViewportSize({ width: 2040, height: 800 });
    await sheet.setContent(
      `<body style="margin:24px;background:${paper};color:${ink};font:600 18px Geist,system-ui;display:grid;grid-template-columns:repeat(3,1fr);gap:24px;align-items:start">${sheets[
        theme
      ]
        .map(
          ([name, image]) =>
            `<figure style="margin:0"><figcaption style="margin-bottom:8px">${name}</figcaption><img style="max-width:100%;border-radius:12px" src="data:image/png;base64,${image}"></figure>`,
        )
        .join("")}`,
    );
    await sheet.screenshot({ path: join(shots, `56-empty-states-${theme}.png`), fullPage: true });
  }
});
