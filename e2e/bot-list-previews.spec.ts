import type { Page, Route } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in";
import { botLauncher, createLocalBot } from "./support/bot-dock";

const user = "e2e-user";
// A machine only takes a bot for a workspace with a real id.
const team = "497141d7-7756-46ad-a1f7-5af3dc35bc70";
const lastAt = "2026-12-19T12:00:00.000Z";
// What each team bot last said, and the one plain line its row shows.
const said: Record<string, [string, string]> = {
  pm: [
    "## Launch\n\n**Two items** still need a [decision](https://example.com).",
    "Launch Two items still need a decision.",
  ],
  scribe: ["- Drafted `notes.md`\n- Sent it", "Drafted notes.md Sent it"],
  research: ["Long answer. ".repeat(40), "Long answer. Long answer."],
};
const names = [...Object.keys(said), "quiet"];

/** Studio with team bots; `answer` decides when a conversation is sent. */
async function studio(page: Page, answer: (send: () => Promise<void>) => Promise<void>) {
  await signedIn(page, "Maya", undefined, { teamPilot: true });
  await page.route("**/api/v1/team/**", async (route: Route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: null,
          teams: [{ id: team, name: "Studio", owner: user }],
          invitations: [],
          models: ["fixture"],
          held: 0,
          spent: 0,
          micros: 1000000,
          turnReserve: 250000,
          ledger: [],
        },
      });
    if (path.endsWith("/" + team))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Maya" }],
          rooms: names.map((name) => ({
            id: name + "-chat",
            name,
            kind: "dm",
            people: [user],
            bots: [name],
            lastAt: said[name] ? lastAt : null,
          })),
          bots: names.map((name) => ({
            id: name,
            name,
            owner: user,
            model: "fixture",
            sharedWith: [],
            canDm: true,
          })),
          tasks: [],
          artifacts: [],
          pulls: [],
        },
      });
    const name = names.find((name) => path.endsWith(`/rooms/${name}-chat`));
    if (!name) return route.fallback();
    const text = said[name]?.[0];
    return answer(() =>
      route.fulfill({
        json: {
          messages: text
            ? [{ id: "last", botId: name, userId: null, text, createdAt: lastAt }]
            : [],
          turns: [],
          actions: [],
        },
      }),
    );
  });
  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
}

/** Every height the list has from the moment it is there, each frame. */
async function watchHeights(page: Page) {
  await page.evaluate(() => {
    const heights: number[] = [];
    Object.assign(window, { listHeights: heights });
    const look = () => {
      const panel = document
        .querySelector('[data-bot-dock] input[type="search"]')
        ?.closest<HTMLElement>('[tabindex="-1"]');
      if (panel) heights.push(panel.offsetHeight);
      requestAnimationFrame(look);
    };
    look();
  });
  return () =>
    page.evaluate(() => [...new Set((window as unknown as { listHeights: number[] }).listHeights)]);
}
const row = (page: Page, name: string) =>
  page.getByRole("complementary", { name: "Bot chats" }).getByRole("button", { name, exact: true });

test("the first open of the Bots list has every bot's last message", async ({ page }) => {
  test.setTimeout(60_000);
  const reads: { before?: number; after?: number }[] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const text = String(payload);
      if (!text.includes('"agent.request"')) return;
      const { operation } = JSON.parse(text) as { operation: { kind: string; before?: number } };
      if (operation.kind === "read") reads.push(operation);
    }),
  );
  await studio(page, (send) => send());
  await createLocalBot(page, "Writer");
  const prompt = page.getByPlaceholder("Message @writer");
  await prompt.fill("Draft the announcement.");
  await prompt.press("Enter");
  await expect(page.getByText("Hello from Codex", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();

  reads.length = 0;
  const loaded = Promise.all(
    Object.keys(said).map((name) => page.waitForResponse(`**/rooms/${name}-chat`)),
  );
  await page.reload();
  await loaded;
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  await expect(botLauncher(page)).toHaveAccessibleName(/2 more$/);
  const heights = await watchHeights(page);
  await botLauncher(page).click();
  // There as the list is, not a moment later.
  await expect(row(page, "writer")).toBeVisible();
  const first = await page
    .locator("[data-bot-preview]")
    .evaluateAll((lines) => lines.map((line) => line.textContent));
  expect(first).toHaveLength(4);
  await expect(row(page, "writer").locator("[data-bot-preview]")).toHaveText("Hello from Codex");
  for (const [name, [, line]] of Object.entries(said)) {
    const preview = row(page, name).locator("[data-bot-preview]");
    await expect(preview).toContainText(line);
    expect(first).toContain(await preview.textContent());
  }
  // One line, cut with an ellipsis.
  const long = row(page, "research").locator("[data-bot-preview]");
  await expect(long).toHaveCSS("text-overflow", "ellipsis");
  expect(await long.evaluate((line) => line.scrollWidth > line.clientWidth)).toBe(true);
  const tall = (name: string) =>
    row(page, name)
      .locator("[data-bot-preview]")
      .evaluate((line) => (line as HTMLElement).offsetHeight);
  expect(await tall("research")).toBe(await tall("writer"));
  // No messages, no second line.
  await expect(row(page, "quiet").locator("[data-bot-preview]")).toHaveCount(0);
  await page.waitForTimeout(1_000);
  expect(await heights()).toHaveLength(1);
  // A read without a cursor would have started the bot's agent.
  expect(reads.every((read) => read.before !== undefined)).toBe(true);

  // The daemon outlives this test, and so would its bot.
  await row(page, "writer").click();
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await page.getByRole("button", { name: "Bot settings", exact: true }).click();
  await page.getByRole("button", { name: "Remove bot", exact: true }).click();
  await page.getByRole("button", { name: "Remove bot", exact: true }).click();
  await expect(prompt).toHaveCount(0);
});

test("a preview still on its way keeps its line, then fades in", async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await studio(page, async (send) => {
    await held;
    await send();
  });
  const heights = await watchHeights(page);
  await botLauncher(page).click();
  await expect(page.locator('[data-bot-preview="loading"]')).toHaveCount(3);
  // Laid out, not as drawn: the panel is still growing.
  const height = () => row(page, "pm").evaluate((element) => element.offsetHeight);
  const waiting = await height();
  release();
  const line = row(page, "pm").locator('[data-bot-preview=""]');
  await expect(line).toHaveText("Launch Two items still need a decision.");
  await expect(line.locator("span")).toHaveCSS("animation-name", "enter");
  await expect(page.locator('[data-bot-preview="loading"]')).toHaveCount(0);
  expect(await height()).toBe(waiting);
  expect(await heights()).toHaveLength(1);
});
