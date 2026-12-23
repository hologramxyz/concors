import type { Locator, Page } from "@playwright/test";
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

// pm answering in groups of three, some of them one short line, so a toolbar can show right beside
// another bubble's avatar.
const grouped = messages.map((message, i) => ({
  ...message,
  botId: i % 4 ? "pm" : null,
  userId: i % 4 ? null : "e2e-user",
  text: i % 3 ? message.text : "Short " + i,
}));

async function team(
  page: Page,
  names: string[],
  teamName = "Studio",
  teamId = "pilot",
  history = messages,
) {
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
          messages: room.lastAt ? history : [],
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
  // No floating chat opens over a full chat any more (picking a bot switches it), so nothing else
  // floats over these messages.
});

test("on a narrow window a thread opens over the full chat's floating header", async ({ page }) => {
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
  // The header's shield stays under the thread, so its own controls take the press.
  await close.click();
  await expect(close).toHaveCount(0);
  // Leaving the full chat brings pm back to the launcher.
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(launcher).toHaveAccessibleName("Bots: pm and scribe");
});

/** Each face and circle in the launcher's stack, as boxes to compare. */
const stackBoxes = (page: Page) =>
  page
    .getByRole("button", { name: /^Bots(: |$)/ })
    .locator("[data-bot-avatar], [data-bot-count]")
    .evaluateAll((nodes) =>
      nodes.flatMap((node) => {
        const own = node.getBoundingClientRect();
        const circle = (node.parentElement ?? node).getBoundingClientRect();
        return [own, circle].map((r) => [r.x, r.y, r.width, r.height].join(","));
      }),
    );

/** Pixels that differ clearly between two screenshots (antialiased edges vary by a level). */
const changed = (page: Page, a: Buffer, b: Buffer) =>
  page.evaluate(
    async ([a, b]) => {
      const read = async (data: string) => {
        const image = await createImageBitmap(
          await (await fetch("data:image/png;base64," + data)).blob(),
        );
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("No 2D context");
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [x, y] = await Promise.all([read(a), read(b)]);
      let count = 0;
      for (let i = 0; i < x.length; i += 4)
        if ([0, 1, 2, 3].some((c) => Math.abs((x[i + c] ?? 0) - (y[i + c] ?? 0)) > 16)) count++;
      return count;
    },
    [a.toString("base64"), b.toString("base64")],
  );

test("hovering the launcher moves nothing and plays each face's expression once", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research", "notes", "ops"]);
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await expect(launcher).toHaveAccessibleName("Bots: pm, scribe, research and 2 more");
  const face = launcher.locator("[data-bot-avatar]").first();
  await expect(face.locator("canvas")).toHaveCount(1);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  const before = await stackBoxes(page);
  const box = await launcher.boundingBox();
  if (!box) throw new Error("No launcher");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // Frames under the pointer only: the pill's hover fill shows around each face.
  const frames: Buffer[] = [];
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(120);
    expect(await stackBoxes(page)).toEqual(before);
    frames.push(await face.screenshot());
  }
  let looked = 0;
  for (const frame of frames.slice(1))
    looked = Math.max(looked, await changed(page, frames[0] ?? frame, frame));
  // The eyes changed while it looked, and then it stopped again, still under the pointer.
  expect(looked).toBeGreaterThan(4);
  await page.waitForTimeout(1500);
  const settled = await face.screenshot();
  await page.waitForTimeout(600);
  expect(await changed(page, settled, await face.screenshot())).toBe(0);
  expect(await stackBoxes(page)).toEqual(before);
});

test("with reduced motion, hovering the launcher plays no expression", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await team(page, ["pm", "scribe"]);
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const face = launcher.locator("[data-bot-avatar]").first();
  await expect(face.locator("canvas")).toHaveCount(1);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
  const before = await stackBoxes(page);
  const box = await launcher.boundingBox();
  if (!box) throw new Error("No launcher");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // Under the pointer from the start: the pill's hover fill shows around the face.
  await page.waitForTimeout(100);
  const rest = await face.screenshot();
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(150);
    expect(await changed(page, rest, await face.screenshot())).toBe(0);
  }
  expect(await stackBoxes(page)).toEqual(before);
});

test("the Bots panel leaves out the bot whose full chat is open, as the stack does", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research", "notes", "ops"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const rows = dock.getByRole("button", { name: /^(pm|scribe|research|notes|ops)\b/ });
  await launcher.click();
  await expect(rows).toHaveCount(5);
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await dock.getByRole("button", { name: "Expand", exact: true }).click();
  // Three faces and "+1" in the stack, the same four in the panel, pm in neither.
  await expect(launcher).toHaveAccessibleName("Bots: scribe, research, notes and 1 more");
  await launcher.click();
  await expect(rows).toHaveCount(4);
  await expect(dock.getByRole("button", { name: "pm", exact: true })).toHaveCount(0);
  // Search follows the same rule: "p" finds ops, not pm.
  await dock.getByRole("searchbox", { name: "Search bots" }).fill("p");
  await expect(rows).toHaveCount(1);
  await expect(dock.getByRole("button", { name: "ops", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  // Off its chat, pm is back in both.
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(launcher).toHaveAccessibleName("Bots: pm, scribe, research and 2 more");
  await launcher.click();
  await expect(rows).toHaveCount(5);
});

test("the launcher's faces stay still when it comes back after a hover", async ({ page }) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research"]);
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const face = launcher.locator("[data-bot-avatar]").first();
  await expect(face.locator("canvas")).toHaveCount(1);
  // Hover, then open and close the panel: the launcher goes away and comes back.
  await launcher.hover();
  await page.waitForTimeout(2000);
  await launcher.click();
  // Closed from the keyboard, so the pointer is nowhere near when the launcher is back.
  await page.mouse.move(5, 5);
  await page.getByRole("button", { name: "Close bot chats" }).focus();
  await page.keyboard.press("Enter");
  await expect(face.locator("canvas")).toHaveCount(1);
  await page.waitForTimeout(200);
  const rest = await face.screenshot();
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(200);
    expect(await changed(page, rest, await face.screenshot())).toBe(0);
  }
});

test("the Bots panel's X and Esc close everything, even reached from a chat's back arrow", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const chat = dock.getByRole("region", { name: "pm", exact: true });
  const search = dock.getByRole("searchbox", { name: "Search bots" });
  for (const how of ["X", "Escape"]) {
    await launcher.click();
    await dock.getByRole("button", { name: "pm", exact: true }).click();
    await expect(chat).toBeVisible();
    // The back arrow is the way from a chat to the list.
    await dock.getByRole("button", { name: "All bots" }).click();
    await expect(search).toBeVisible();
    if (how === "X") await dock.getByRole("button", { name: "Close bot chats" }).click();
    else await page.keyboard.press("Escape");
    await expect(launcher).toBeVisible();
    await expect(search).toHaveCount(0);
    await expect(chat).toBeHidden();
  }
});

test("the launcher's faces are the first rows of the Bots panel, in the same order", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research", "notes", "ops"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const names = (where: Locator) =>
    where
      .locator("[data-bot-character]")
      .evaluateAll((list) =>
        list
          .filter((face) => face.checkVisibility())
          .map((face) => face.getAttribute("data-bot-character")),
      );
  const panelOrder = async () => {
    await launcher.click();
    const order = await names(dock.locator("button:has([data-bot-character])"));
    await dock.getByRole("button", { name: "Close bot chats" }).click();
    await expect(launcher).toBeVisible();
    return order;
  };
  const listed = await panelOrder();
  expect(listed).toHaveLength(5);
  expect(await names(launcher)).toEqual(listed.slice(0, 3));
  // Opening and putting away a bot further down does not move it to the front of the stack.
  for (const bot of ["ops", "notes"]) {
    await launcher.click();
    await dock.getByRole("button", { name: bot, exact: true }).click();
    await expect(dock.getByRole("region", { name: bot, exact: true })).toBeVisible();
    await dock.getByRole("button", { name: "Close bot chats" }).click();
    await expect(launcher).toBeVisible();
    const now = await panelOrder();
    expect(now).toEqual(listed);
    expect(await names(launcher)).toEqual(now.slice(0, 3));
  }
});

test("picking a bot from the launcher over a full chat switches the full chat to it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await launcher.click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await dock.getByRole("button", { name: "Expand", exact: true }).click();
  await expect(page.getByRole("button", { name: "Collapse", exact: true })).toBeVisible();
  await expect(launcher).toHaveAccessibleName("Bots: scribe and research");
  // From the stack's panel, scribe replaces pm's full chat; nothing floats on top.
  await launcher.click();
  await dock.getByRole("button", { name: "scribe", exact: true }).click();
  await expect(page.getByPlaceholder("Message @scribe")).toBeVisible();
  await expect(dock.getByRole("region")).toHaveCount(0);
  await expect(launcher).toHaveAccessibleName("Bots: pm and research");
  // Collapse still goes back to Tasks, scribe floating over it.
  await page.getByRole("button", { name: "Collapse", exact: true }).click();
  await expect(dock.getByRole("region", { name: "scribe", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tasks", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("hovering bubbles never re-renders, moves or repaints a bot's avatar", async ({ page }) => {
  test.setTimeout(120_000);
  // Dark, where the toolbar's shadow is deepest.
  await page.emulateMedia({ colorScheme: "dark" });
  await team(page, ["pm", "scribe"], "Studio", "pilot", grouped);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await page.getByRole("button", { name: /^Bots(: |$)/ }).click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  // The pixels of the avatar that are its face and body, not the column behind it.
  const pebble = (png: Buffer) =>
    page.evaluate(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No canvas");
      context.drawImage(image, 0, 0);
      return [...context.getImageData(0, 0, image.width, image.height).data];
    }, png.toString("base64"));
  for (const where of ["floating", "full"]) {
    if (where === "full") await dock.getByRole("button", { name: "Expand", exact: true }).click();
    const chat = where === "full" ? page.getByRole("log", { name: "Conversation" }) : dock;
    await expect(chat.getByText("Message number 29")).toBeVisible();
    await page.mouse.move(2, 300);
    const avatars = chat.locator("[data-team-message] [data-bot-avatar]");
    const rows = chat.locator("[data-bubble-row]");
    await expect.poll(() => avatars.count()).toBeGreaterThan(3);
    const last = (await avatars.count()) - 3;
    // Settled: each face has drawn its first frame.
    await page.waitForTimeout(1500);
    await avatars.evaluateAll((list) => {
      (window as unknown as { avatars: Element[] }).avatars = list;
    });
    const places = async () => [
      ...(await avatars.evaluateAll((list) =>
        list.map((avatar) => JSON.stringify(avatar.getBoundingClientRect())),
      )),
      ...(await rows.evaluateAll((list) =>
        list.map((row) => JSON.stringify(row.getBoundingClientRect())),
      )),
    ];
    const before = await places();
    const still = [];
    for (let index = last; index < last + 3; index++)
      still.push(await pebble(await avatars.nth(index).screenshot()));
    const bubbles = chat.locator("[data-bot-bubble]");
    const count = await bubbles.count();
    let hovered = 0;
    for (let index = count - 8; index < count; index++) {
      const bubble = bubbles.nth(index);
      const box = await bubble.boundingBox();
      if (!box) throw new Error("No bubble");
      const [x, y] = [box.x + 30, box.y + box.height / 2];
      // Only the bubbles the pointer can reach, not those under a header or out of view.
      const reachable = await bubble.evaluate(
        (element, [x, y]) => element.contains(document.elementFromPoint(x ?? 0, y ?? 0)),
        [x, y],
      );
      if (!reachable) continue;
      await page.mouse.move(x, y);
      const toolbar = page.locator("article:hover [data-bubble-toolbar]");
      await expect.poll(() => toolbar.evaluate((t) => getComputedStyle(t).opacity)).toBe("1");
      // The same nodes, in the same places, with nothing around them moved.
      expect(
        await avatars.evaluateAll((list) => {
          const kept = (window as unknown as { avatars: Element[] }).avatars;
          return list.length === kept.length && list.every((avatar, i) => avatar === kept[i]);
        }),
      ).toBe(true);
      expect(await places()).toEqual(before);
      // Nothing paints across a face: no toolbar and no toolbar's shadow.
      for (let face = 0; face < 3; face++) {
        const base = still[face] ?? [];
        const now = await pebble(await avatars.nth(last + face).screenshot());
        const [r = 0, g = 0, b = 0] = base;
        let changed = 0;
        for (let p = 0; p < base.length; p += 4) {
          const body =
            Math.abs((base[p] ?? 0) - r) +
              Math.abs((base[p + 1] ?? 0) - g) +
              Math.abs((base[p + 2] ?? 0) - b) >
            60;
          if (body)
            for (let c = 0; c < 3; c++)
              changed = Math.max(changed, Math.abs((base[p + c] ?? 0) - (now[p + c] ?? 0)));
        }
        expect(changed, `${where}: bubble ${index} over face ${last + face}`).toBe(0);
      }
      hovered++;
    }
    expect(hovered).toBeGreaterThanOrEqual(3);
    await page.mouse.move(2, 300);
  }
});
