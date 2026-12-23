import type { Page } from "@playwright/test";
import { expect, signedIn, test } from "./signed-in";

// A long conversation with pm, so messages scroll under the full chat's floating header.
const at = (minutes: number) =>
  new Date(Date.parse("2026-12-19T12:00:00.000Z") + minutes * 60_000).toISOString();
const messages = Array.from({ length: 30 }, (_, i) => ({
  id: "m" + i,
  botId: i % 2 ? "pm" : null,
  userId: i % 2 ? null : "e2e-user",
  text: "Message number " + i + " with some words to make it wider",
  createdAt: at(i * 10),
}));

async function team(page: Page, names: string[], teamName = "Studio", teamId = "pilot") {
  await signedIn(page, "Maya", undefined, { teamPilot: true });
  const user = "e2e-user";
  const studio = { id: teamId, name: teamName, owner: user };
  const bots = names.map((name) => ({
    id: name,
    name,
    owner: user,
    model: "fixture",
    sharedWith: [],
    canDm: true,
  }));
  const lastAt = "2026-12-19T12:00:00.000Z";
  const rooms = bots.map((bot) => ({
    id: `${bot.id}-chat`,
    name: bot.name,
    kind: "dm",
    people: [user],
    bots: [bot.id],
    ...(bot.id === "pm" ? { lastAt } : {}),
  }));
  await page.route("**/api/v1/team/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: null,
          teams: [studio],
          invitations: [],
          models: ["fixture"],
          held: 0,
          spent: 0,
          micros: 1000000,
          turnReserve: 250000,
          ledger: [],
        },
      });
    if (path.endsWith(`/${teamId}`))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Maya" }],
          rooms,
          bots,
          tasks: [],
          artifacts: [],
          pulls: [],
        },
      });
    const room = rooms.find((candidate) => path.endsWith(`/rooms/${candidate.id}`));
    if (room)
      return route.fulfill({
        json: {
          messages: room.lastAt ? messages : [],
          turns: [],
          actions: [],
        },
      });
    return route.fallback();
  });
  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  if (teamName === "Studio")
    await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
  else await page.keyboard.press("Escape");
}

/** Moves across `box` and reports any message hovered, or showing its toolbar, behind it. */
async function sweep(page: Page, box: { x: number; y: number; width: number; height: number }) {
  const leaks: string[] = [];
  for (let x = box.x + 6; x < box.x + box.width - 6; x += 24)
    for (let y = box.y + 4; y < box.y + box.height - 2; y += 10) {
      await page.mouse.move(x, y);
      const leak = await page.evaluate(() => {
        const article = [...document.querySelectorAll(":hover")].find((e) => e.matches("article"));
        const shown = [...document.querySelectorAll("[data-bubble-toolbar]")].some(
          (toolbar) => Number(getComputedStyle(toolbar).opacity) > 0,
        );
        return article || shown ? (article?.getAttribute("data-team-message") ?? "toolbar") : "";
      });
      if (leak) leaks.push(`${Math.round(x - box.x)},${Math.round(y - box.y)} ${leak}`);
    }
  return leaks;
}

test("headers over a conversation never let the pointer through to its messages", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await page.getByRole("button", { name: /^Bots(: |$)/ }).click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await dock.getByRole("button", { name: "Expand", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  await expect(log.getByText("Message number 29")).toBeVisible();
  // pm's full chat is the page, so the launcher shows only the other bot.
  await expect(page.getByRole("button", { name: /^Bots(: |$)/ })).toHaveAccessibleName(
    "Bots: scribe",
  );
  // Messages scroll under the floating Agent header: from the log's top to its name pill, none of
  // them reacts to the pointer, and the wheel there still scrolls the log.
  const top = await log.boundingBox();
  const pill = await page.locator("[data-agent-name]").boundingBox();
  if (!top || !pill) throw new Error("No header");
  expect(await sweep(page, { ...top, height: pill.y + pill.height - top.y })).toEqual([]);
  const before = await log.evaluate((element) => element.scrollTop);
  await page.mouse.move(top.x + 160, top.y + 20);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => log.evaluate((element) => element.scrollTop)).toBeLessThan(before);
  // scribe's floating chat over pm's: its header does not let the pointer through either.
  await page.getByRole("button", { name: /^Bots(: |$)/ }).click();
  const chat = dock.getByRole("region", { name: "scribe", exact: true });
  await expect(chat).toBeVisible();
  await page.waitForTimeout(500);
  const header = await chat.evaluate((element) => {
    const box = element.firstElementChild?.getBoundingClientRect();
    return box && { x: box.x, y: box.y, width: box.width, height: box.height };
  });
  if (!header) throw new Error("No floating header");
  expect(await sweep(page, header)).toEqual([]);
});

test("on a narrow window a thread opens over the full chat's floating controls", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 800, height: 800 });
  await team(page, ["pm", "scribe"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await launcher.click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await dock.getByRole("button", { name: "Expand", exact: true }).click();
  const log = page.getByRole("log", { name: "Conversation" });
  const last = log.locator("[data-team-message]").last();
  await last.hover();
  await last.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Reply in thread" }).click();
  const close = page.getByRole("button", { name: "Close thread" });
  await expect(close).toBeVisible();
  // Collapse and the header's shield stay under the thread, so its own controls take the press.
  await close.click();
  await expect(close).toHaveCount(0);
  // Leaving the full chat brings pm back to the launcher.
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(launcher).toHaveAccessibleName("Bots: pm and scribe");
});
