import type { Locator, Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { expect, signedIn, test } from "./signed-in";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";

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
  channels: string[] = [],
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
  const all = [
    ...rooms,
    ...channels.map((name) => ({
      id: name,
      name,
      kind: "channel",
      people: [user],
      bots: names,
      lastAt,
    })),
  ];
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
          rooms: all,
          bots,
          tasks: [],
          artifacts: [],
          pulls: [],
        },
      });
    const room = all.find((candidate) => path.endsWith(`/rooms/${candidate.id}`));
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
  // Leaving the full chat, pm still floats over Tasks, where it was opened; closed there, it is back
  // in the launcher.
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const floating = dock.getByRole("region", { name: "pm", exact: true });
  await expect(floating).toBeVisible();
  await floating.getByRole("button", { name: "Close bot chats" }).click();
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

test("the ring between the launcher's faces is the launcher's own colour", async ({ page }) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research", "notes", "ops"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await expect(launcher).toHaveAccessibleName("Bots: pm, scribe, research and 2 more");
  /** How far the ring over the second circle is from the pill beside it, a channel (0-255). */
  const off = async () => {
    const box = await launcher.boundingBox();
    if (!box) throw new Error("No launcher");
    const ring = await launcher
      .locator("[data-face]:has([data-bot-avatar])")
      .nth(1)
      .evaluate((circle) => circle.getBoundingClientRect().top + circle.clientTop / 2);
    // The rows about it, as where a 2px ring lands on whole pixels varies: the closest is it.
    const clip = { x: box.x, y: Math.round(ring) - 2, width: box.width, height: 4 };
    const rows = (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(
        await (await fetch("data:image/png;base64," + data)).blob(),
      );
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      if (!context) throw new Error("No 2D context");
      context.drawImage(image, 0, 0);
      const at = (x: number, y: number) => [...context.getImageData(Math.round(x), y, 1, 1).data];
      return Math.min(
        ...Array.from({ length: image.height }, (_, y) => {
          const pill = at(5, y);
          return Math.max(
            ...at(image.width / 2, y).map((value, i) => Math.abs(value - (pill[i] ?? 0))),
          );
        }),
      );
    }, rows);
  };
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(5, 5);
    await expect.poll(off).toBeLessThanOrEqual(2);
    await launcher.hover();
    await expect.poll(off).toBeLessThanOrEqual(2);
  }
});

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
  // What the face draws, not a screenshot of it: the character writes its face again on every
  // frame even when it is held, and Chrome does not always paint the same edge pixels for the
  // same drawing, so two screenshots of a face that has stopped can differ by a few pixels.
  const drawn = () =>
    face.evaluate((el) => [
      el.querySelector("svg")?.outerHTML,
      el.querySelector("canvas")?.toDataURL(),
    ]);
  const settled = await drawn();
  expect(settled[0]).toBeTruthy();
  await page.waitForTimeout(600);
  expect(await drawn()).toEqual(settled);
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
  // Off its chat, pm still floats over Tasks, where it was opened; closed there, it is back in both.
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(launcher).toHaveAccessibleName("Bots: scribe, research, notes and 1 more");
  await dock
    .getByRole("region", { name: "pm", exact: true })
    .getByRole("button", { name: "Close bot chats" })
    .click();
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

test("the Bots panel's X, Esc and a press outside close only the panel", async ({ page }) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const chat = dock.getByRole("region", { name: "pm", exact: true });
  const search = dock.getByRole("searchbox", { name: "Search bots" });
  await launcher.click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await expect(chat).toBeVisible();
  // A chat has no way back to the list: the rail beside it is.
  await expect(dock.getByRole("button", { name: "All bots" })).toHaveCount(0);
  for (const how of ["X", "Escape", "outside"]) {
    await launcher.click();
    await expect(search).toBeVisible();
    if (how === "X")
      await dock
        .getByRole("button", { name: "Close bot chats" })
        .filter({ visible: true })
        .last()
        .click();
    else if (how === "Escape") await page.keyboard.press("Escape");
    else await page.mouse.click(400, 300);
    await expect(launcher).toBeVisible();
    await expect(search).toHaveCount(0);
    await expect(chat).toBeVisible();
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
    // The panel's own rows, not the rail's copy fading as it opens.
    const order = await names(
      dock.locator(
        'button:has([data-bot-character]):not([aria-hidden="true"], [aria-hidden="true"] *)',
      ),
    );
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
    // In the chat, not the list on its way out, whose row says the same.
    const chat =
      where === "full"
        ? page.getByRole("log", { name: "Conversation" })
        : dock.getByRole("region", { name: "pm", exact: true });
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
        // A composited layer can round an antialiased edge by one 8-bit step.
        // Keep geometry exact above and check every colour channel independently.
        expect(now).toHaveLength(base.length);
        expect(changed, `${where}: bubble ${index} over face ${last + face}`).toBeLessThanOrEqual(
          1,
        );
      }
      hovered++;
    }
    expect(hovered).toBeGreaterThanOrEqual(3);
    await page.mouse.move(2, 300);
  }
});

test("a floating chat resizes from its top and left, stays in its corner and resets", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Tall enough that a chat at its own height has room above it to be pulled taller.
  await page.setViewportSize({ width: 1360, height: 1100 });
  await team(page, ["pm", "scribe"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await page.getByRole("button", { name: /^Bots(: |$)/ }).click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  const chat = dock.getByRole("region", { name: "pm", exact: true });
  const header = chat.locator("[data-chat-header]");
  await expect(chat.getByText("Message number 29")).toBeVisible();
  await page.waitForTimeout(600);
  const box = async () => {
    const value = await chat.boundingBox();
    if (!value) throw new Error("No chat");
    return value;
  };
  const home = await box();
  const corner = (rect: { x: number; y: number; width: number; height: number }) => ({
    right: Math.round(rect.x + rect.width),
    bottom: Math.round(rect.y + rect.height),
  });
  // Only the edges away from the launcher's corner resize it.
  await expect(chat.locator("[data-resize]")).toHaveCount(3);
  for (const edge of ["n", "w", "nw"])
    await expect(chat.locator(`[data-resize="${edge}"]`)).toHaveCount(1);
  // The header no longer moves it.
  const strip = await header.boundingBox();
  if (!strip) throw new Error("No header");
  const middle = { x: strip.x + strip.width / 2 - 40, y: strip.y + strip.height / 2 };
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.down();
  await page.mouse.move(middle.x - 300, middle.y - 120, { steps: 8 });
  await page.mouse.up();
  expect(await box()).toEqual(home);
  await expect(header).not.toHaveCSS("cursor", "grab");
  const pull = async (edge: string, dx: number, dy: number) => {
    const grip = await chat.locator(`[data-resize="${edge}"]`).boundingBox();
    if (!grip) throw new Error("No " + edge);
    const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 8 });
    await page.mouse.up();
    return box();
  };
  // Up from the top: taller, the same width, in the same corner.
  const taller = await pull("n", 0, -60);
  expect(taller.height).toBeCloseTo(home.height + 60, 0);
  expect(taller.width).toBeCloseTo(home.width, 0);
  expect(corner(taller)).toEqual(corner(home));
  // Left from the left edge: wider.
  const wider = await pull("w", -80, 0);
  expect(wider.width).toBeCloseTo(home.width + 80, 0);
  expect(wider.height).toBeCloseTo(taller.height, 0);
  expect(corner(wider)).toEqual(corner(home));
  // From the corner between, both, down to the minimum and up to the pane's room.
  const least = await pull("nw", 2000, 2000);
  expect(least.width).toBeCloseTo(320, 0);
  expect(least.height).toBeCloseTo(360, 0);
  expect(corner(least)).toEqual(corner(home));
  const most = await pull("nw", -3000, -3000);
  const pane = await dock.evaluate((element) =>
    (element.parentElement as HTMLElement).getBoundingClientRect().toJSON(),
  );
  expect(most.x).toBeCloseTo(pane.left + 16, 0);
  expect(most.y).toBeCloseTo(pane.top + 48 + 16, 0);
  expect(corner(most)).toEqual(corner(home));
  // The composer stays at the foot.
  const composer = await chat.getByRole("textbox").boundingBox();
  if (!composer) throw new Error("No composer");
  expect(most.y + most.height - (composer.y + composer.height)).toBeLessThan(80);
  // Put away and opened again, it comes back at that size.
  const chosen = await pull("nw", 300, 200);
  await chat.getByRole("button", { name: "Close bot chats" }).click();
  await expect(chat).toBeHidden();
  await page.getByRole("button", { name: /^Bots(: |$)/ }).click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await expect(chat).toBeVisible();
  await page.waitForTimeout(800);
  expect(await box()).toEqual(chosen);
  // A smaller window shrinks it to fit, in its corner; the size chosen comes back with the room.
  await page.setViewportSize({ width: 900, height: 560 });
  await expect
    .poll(async () => {
      const rect = await box();
      const now = await dock.evaluate((element) =>
        (element.parentElement as HTMLElement).getBoundingClientRect().toJSON(),
      );
      return (
        rect.x >= now.left + 15.5 &&
        rect.y >= now.top + 63.5 &&
        // Over the 44 rail, 16 from the foot, by the 12 gap.
        Math.round(now.bottom - 72 - (rect.y + rect.height)) === 0 &&
        rect.width < chosen.width &&
        rect.height < chosen.height
      );
    })
    .toBe(true);
  await page.setViewportSize({ width: 1360, height: 1100 });
  await expect.poll(async () => JSON.stringify(await box())).toBe(JSON.stringify(chosen));
  // A double-click on the header puts it back to its own size.
  const again = await header.boundingBox();
  if (!again) throw new Error("No header");
  await page.mouse.dblclick(again.x + again.width / 2 - 40, again.y + again.height / 2);
  await expect.poll(async () => JSON.stringify(await box())).toBe(JSON.stringify(home));
  await expect(chat).not.toHaveAttribute("data-sized");
});

test("pressing and double-clicking in a dialog the chat's header opened leaves the chat as it is", async ({
  page,
}) => {
  await team(page, ["pm", "scribe"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  await page.getByRole("button", { name: /^Bots(: |$)/ }).click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  const chat = dock.getByRole("region", { name: "pm", exact: true });
  await expect(chat.getByText("Message number 29")).toBeVisible();
  await page.waitForTimeout(600);
  const before = await chat.boundingBox();
  await chat.getByRole("button", { name: "Edit bot", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const title = await dialog.getByRole("heading").first().boundingBox();
  if (!title) throw new Error("No title");
  await page.mouse.move(title.x + 4, title.y + title.height / 2);
  await page.mouse.down();
  await page.mouse.move(title.x - 300, title.y - 100, { steps: 6 });
  await page.mouse.up();
  await page.mouse.dblclick(title.x + 4, title.y + title.height / 2);
  // The modal hides the page from the accessibility tree, so the chat is found by its label.
  const sized = page.locator('[data-bot-dock] [role="region"][aria-label="pm"]');
  await expect(sized).not.toHaveAttribute("data-sized");
  expect(await sized.boundingBox()).toEqual(before);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await chat.boundingBox()).toEqual(before);
});

test("widening a floating chat pushes the one before it left, never squeezing it", async ({
  page,
}) => {
  await team(page, ["pm", "scribe"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await launcher.click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  const pm = dock.getByRole("region", { name: "pm", exact: true });
  await expect(pm).toBeVisible();
  await launcher.click();
  await dock.getByRole("button", { name: "scribe", exact: true }).click();
  const scribe = dock.getByRole("region", { name: "scribe", exact: true });
  await expect(scribe).toBeVisible();
  await page.waitForTimeout(800);
  const box = async (chat: typeof pm) => {
    const value = await chat.boundingBox();
    if (!value) throw new Error("No chat");
    return value;
  };
  // The newer chat is on the right, over the rail.
  const [before, newest] = [await box(pm), await box(scribe)];
  expect(before.x + before.width + 12).toBeCloseTo(newest.x, 0);
  const grip = await scribe.locator('[data-resize="w"]').boundingBox();
  if (!grip) throw new Error("No edge");
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x - 3000, grip.y, { steps: 10 });
  await page.mouse.up();
  // It grows left to the row's width, its right edge where it was; pm keeps its size and is
  // pushed left, past the row's edge, which now scrolls.
  await expect
    .poll(() => dock.evaluate((element) => element.getAnimations({ subtree: true }).length))
    .toBe(0);
  const [after, pushed] = [await box(scribe), await box(pm)];
  const row = await dock.locator("[data-bot-row]").boundingBox();
  if (!row) throw new Error("No row");
  expect(after.x + after.width).toBeCloseTo(newest.x + newest.width, 0);
  expect(after.width).toBeCloseTo(row.width, 0);
  expect({ width: pushed.width, height: pushed.height }).toEqual({
    width: before.width,
    height: before.height,
  });
  expect(pushed.x + pushed.width + 12).toBeCloseTo(after.x, 0);
});

test("chats open in a row over the rail, slide for the panel and scroll past its left edge", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const bots = ["pm", "scribe", "research", "notes", "ops"];
  await team(page, bots);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const row = dock.locator("[data-bot-row]");
  const fade = row.locator("xpath=..");
  const chat = (name: string) => dock.getByRole("region", { name, exact: true });
  const settled = () =>
    expect
      .poll(() => dock.evaluate((element) => element.getAnimations({ subtree: true }).length))
      .toBe(0);
  const box = async (name: string) => {
    const value = await chat(name).boundingBox();
    if (!value) throw new Error("No " + name);
    return value;
  };
  const railFaces = () =>
    launcher
      .locator("[data-bot-character]")
      .evaluateAll((list) => list.map((face) => face.getAttribute("data-bot-character")));
  const open = async (name: string) => {
    await launcher.click();
    await dock.getByRole("button", { name, exact: true }).click();
    await expect(chat(name)).toBeVisible();
    await settled();
  };
  // A, then B: B opens on the right, over the rail on its right edge, A moves left; neither is
  // in the rail.
  await open("pm");
  await open("scribe");
  const [a, b] = [await box("pm"), await box("scribe")];
  const rail = await launcher.boundingBox();
  if (!rail) throw new Error("No rail");
  expect(Math.abs(a.x + a.width + 12 - b.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(b.x + b.width - (rail.x + rail.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(b.y + b.height + 12 - rail.y)).toBeLessThanOrEqual(1);
  expect(await railFaces()).not.toContain("pm");
  expect(await railFaces()).not.toContain("scribe");
  // The panel: the row slides left to its edge, so it covers neither chat.
  await launcher.click();
  const search = dock.getByRole("searchbox", { name: "Search bots" });
  await expect(search).toBeVisible();
  await settled();
  const panel = await search.locator("xpath=../..").boundingBox();
  if (!panel) throw new Error("No panel");
  const slid = await box("scribe");
  expect(Math.abs(slid.x + slid.width + 12 - panel.x)).toBeLessThanOrEqual(1);
  expect((await box("pm")).x).toBeLessThan(a.x);
  // Closing the panel puts the row back.
  await page.keyboard.press("Escape");
  await expect(search).toHaveCount(0);
  await settled();
  expect(await box("scribe")).toEqual(b);
  // Enough to overflow: the row scrolls, by exactly the chats, at rest at its right end with the
  // newest beside the rail and a fade on the left only.
  await open("research");
  await open("notes");
  // The row scrolls from its right end, where `scrollLeft` is 0 (negative to the left of it): as
  // how far it is from its left end.
  const scroll = () =>
    row.evaluate((element) => ({
      left: element.scrollWidth - element.clientWidth + element.scrollLeft,
      max: element.scrollWidth - element.clientWidth,
      width: element.scrollWidth,
    }));
  let now = await scroll();
  expect(now.max).toBeGreaterThan(0);
  expect(Math.abs(now.left - now.max)).toBeLessThan(1);
  expect(Math.abs(now.width - (4 * 512 + 3 * 12))).toBeLessThanOrEqual(1);
  const newest = await box("notes");
  expect(Math.abs(newest.x + newest.width - (rail.x + rail.width))).toBeLessThanOrEqual(1);
  await expect(fade).toHaveAttribute("data-fade-start", "true");
  await expect(fade).toHaveAttribute("data-fade-end", "false");
  // Scrolled all the way left it stops at the oldest, with no bounce past it, and fades on the
  // right only.
  await page.mouse.move(newest.x + 44, newest.y + 200);
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(-600, 0);
    await page.waitForTimeout(100);
  }
  await expect.poll(async () => (await scroll()).left).toBe(0);
  await expect(fade).toHaveAttribute("data-fade-start", "false");
  await expect(fade).toHaveAttribute("data-fade-end", "true");
  expect(Math.abs((await box("pm")).x - ((await row.boundingBox())?.x ?? 0))).toBeLessThanOrEqual(
    1,
  );
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(600, 0);
    await page.waitForTimeout(100);
  }
  await expect
    .poll(async () => {
      now = await scroll();
      return Math.abs(now.left - now.max) < 1;
    })
    .toBe(true);
  // Opening the panel brings the row back to its right end.
  await page.mouse.wheel(-300, 0);
  await expect.poll(async () => (await scroll()).left).toBeLessThan(now.max - 1);
  await launcher.click();
  await expect(dock.getByRole("button", { name: "ops", exact: true })).toBeVisible();
  await expect
    .poll(async () => Math.abs((await scroll()).left - (await scroll()).max) < 1)
    .toBe(true);
  await page.keyboard.press("Escape");
  await settled();
  // Closing A, scrolled into view, puts it back in the rail, and the rest close up the gap.
  await page.mouse.move(newest.x + 44, newest.y + 220);
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(-600, 0);
    await page.waitForTimeout(100);
  }
  await expect.poll(async () => (await scroll()).left).toBe(0);
  const closeA = await chat("pm").getByRole("button", { name: "Close bot chats" }).boundingBox();
  if (!closeA) throw new Error("No close");
  await page.mouse.click(closeA.x + closeA.width / 2, closeA.y + closeA.height / 2);
  await expect(chat("pm")).toBeHidden();
  await settled();
  expect(await railFaces()).toContain("pm");
  const [scribe, research] = [await box("scribe"), await box("research")];
  expect(Math.abs(scribe.x + scribe.width + 12 - research.x)).toBeLessThanOrEqual(1);
  expect((await scroll()).width).toBeCloseTo(3 * 512 + 2 * 12, 0);
  // The search field stays while the list gets shorter, by how many bots there are.
  await launcher.click();
  await expect(search).toBeVisible();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await expect(chat("pm")).toBeVisible();
  await settled();
  await launcher.click();
  await expect(dock.getByRole("button", { name: "ops", exact: true })).toBeVisible();
  await expect(search).toBeVisible();
  await dock.getByRole("button", { name: "ops", exact: true }).click();
  await expect(chat("ops")).toBeVisible();
  await settled();
  // Every bot open: the rail is the plain launcher, for the panel and New bot, and the panel says
  // they are all open, not that there are none.
  await expect(page.getByRole("button", { name: "Bots", exact: true })).toBeVisible();
  await expect(launcher.locator("[data-bot-character]")).toHaveCount(0);
  for (const name of bots) await expect(chat(name)).toBeVisible();
  await launcher.click();
  await expect(dock.getByText("All bots are open")).toBeVisible();
  await expect(dock.getByText("No bots yet")).toHaveCount(0);
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await settled();
  // Five chats: the row never scrolls past its right end, by a swipe or by setting it.
  const ops = await box("ops");
  const plain = await launcher.boundingBox();
  await page.mouse.move(ops.x + 100, ops.y + 200);
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(600, 0);
    await page.waitForTimeout(100);
  }
  now = await scroll();
  expect(Math.abs(now.left - now.max)).toBeLessThan(1);
  await row.evaluate((element) => {
    element.scrollLeft = 900;
  });
  now = await scroll();
  expect(Math.abs(now.left - now.max)).toBeLessThan(1);
  expect(Math.abs(ops.x + ops.width - ((plain?.x ?? 0) + (plain?.width ?? 0)))).toBeLessThanOrEqual(
    1,
  );
  expect(await box("ops")).toEqual(ops);
});

test("the row's edge covers the page behind it, over a chat taller than the rest", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Tall enough that a chat at its own height has room above it to be pulled taller, and wide
  // enough that the oldest of three still shows a part to pull it by.
  await page.setViewportSize({ width: 1500, height: 1100 });
  await team(page, ["pm", "scribe", "research"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const row = dock.locator("[data-bot-row]");
  const fade = row.locator("xpath=..");
  const settled = () =>
    expect
      .poll(() => dock.evaluate((element) => element.getAnimations({ subtree: true }).length))
      .toBe(0);
  for (const name of ["pm", "scribe", "research"]) {
    await launcher.click();
    await dock.getByRole("button", { name, exact: true }).click();
    await settled();
  }
  // pm, the oldest, runs past the row's left edge: pulled up from its top, taller than the rest.
  await expect(fade).toHaveAttribute("data-fade-start", "true");
  const edge = await row.boundingBox();
  const top = await dock
    .locator('[role="region"][aria-label="pm"] [data-resize="n"]')
    .boundingBox();
  if (!edge || !top) throw new Error("No row");
  await page.mouse.move(edge.x + 120, top.y + top.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + 120, top.y - 140, { steps: 8 });
  await page.mouse.up();
  await page.mouse.move(edge.x + 600, 40);
  await settled();
  const pm = await dock.getByRole("region", { name: "pm", exact: true }).boundingBox();
  const scribe = await dock.getByRole("region", { name: "scribe", exact: true }).boundingBox();
  if (!pm || !scribe) throw new Error("No chats");
  expect(pm.y).toBeLessThan(scribe.y - 100);
  // The fade is laid over the row's full height, the tallest chat's, and masks nothing.
  const cover = await fade.locator(':scope > [data-edge-blur="start"]').boundingBox();
  expect(cover?.y).toBeLessThanOrEqual(pm.y);
  expect((cover?.y ?? 0) + (cover?.height ?? 0)).toBeGreaterThanOrEqual(pm.y + pm.height);
  expect(await fade.evaluate((element) => getComputedStyle(element).maskImage)).toBe("none");
  // At its very edge it is the page's surface, from pm's top to the bottom, in both themes:
  // nothing of pm or of the page behind shows through.
  const strip = { x: edge.x, y: pm.y, width: 3, height: pm.height };
  const covered = [];
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(200);
    covered.push(await page.screenshot({ clip: strip }));
  }
  await page.addStyleTag({
    content:
      "[data-bot-dock] [role=region], [data-content-panel] * { visibility: hidden !important; }",
  });
  for (const [index, scheme] of (["light", "dark"] as const).entries()) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(200);
    const bare = await page.screenshot({ clip: strip });
    expect(await changed(page, covered[index] ?? bare, bare)).toBe(0);
  }
});

test("Collapse puts the floating row back as it was, in order and at its sizes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // Wide enough for all three chats, one of them widened, with none past the row's edge.
  await page.setViewportSize({ width: 2000, height: 850 });
  await team(page, ["pm", "scribe", "research", "notes"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const chat = (name: string) => dock.getByRole("region", { name, exact: true });
  const settled = () =>
    expect
      .poll(() => dock.evaluate((element) => element.getAnimations({ subtree: true }).length))
      .toBe(0);
  const boxes = () =>
    Promise.all(["pm", "scribe", "research"].map(async (name) => chat(name).boundingBox()));
  for (const name of ["pm", "scribe", "research"]) {
    await launcher.click();
    await dock.getByRole("button", { name, exact: true }).click();
    await settled();
  }
  // scribe, in the middle, made wider.
  const edge = await chat("scribe").locator('[data-resize="w"]').boundingBox();
  if (!edge) throw new Error("No edge");
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x - 60, edge.y + edge.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(40, 40);
  await settled();
  const before = await boxes();
  expect(before[1]?.width).toBeGreaterThan((before[0]?.width ?? 0) + 40);
  // Expand scribe: the others go with the page; Collapse brings back all three.
  await chat("scribe").getByRole("button", { name: "Expand", exact: true }).click();
  await expect(page.getByRole("button", { name: "Collapse", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Collapse", exact: true }).click();
  for (const name of ["pm", "scribe", "research"]) await expect(chat(name)).toBeVisible();
  await expect(chat("notes")).toBeHidden();
  await settled();
  expect(await boxes()).toEqual(before);
  await expect(chat("scribe").getByRole("textbox")).toBeFocused();
  expect(await launcher.locator("[data-bot-character]").count()).toBe(1);
});

test("a list reopened while it closes keeps its opacity, and a closing chat its content", async ({
  page,
}) => {
  await team(page, ["pm", "scribe", "research"]);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const settled = () =>
    expect
      .poll(() => dock.evaluate((element) => element.getAnimations({ subtree: true }).length))
      .toBe(0);
  // Pause each closing animation as soon as its copy is mounted. That lets
  // Playwright click the visible control normally, even on a slow runner.
  const holdClose = async (target: "panel" | "chat", at: number) => {
    await dock.evaluate(
      (element, { target, at }) => {
        const layer =
          target === "panel" ? element : element.querySelector("[data-bot-row]")?.parentElement;
        if (!layer) throw new Error("No chat row");
        // React appends the copy in the click handler and starts its motion in
        // a layout effect. Wait for both before seeking the animation.
        const hold = () => {
          const shell = layer.querySelector(":scope > [aria-hidden][inert]");
          const animations = shell?.getAnimations({ subtree: true }) ?? [];
          if (!animations.length) return requestAnimationFrame(hold);
          for (const animation of animations) {
            animation.pause();
            animation.currentTime = at;
          }
          shell?.setAttribute("data-test-held", "");
        };
        requestAnimationFrame(hold);
      },
      { target, at },
    );
    await dock.getByRole("button", { name: "Close bot chats", exact: true }).click();
    await expect(dock.locator("[data-test-held]")).toHaveCount(1);
  };
  await launcher.click();
  await expect(dock.getByRole("searchbox")).toBeVisible();
  await settled();
  // Closing, held at 160ms, then opened again: the panel starts as faded as its shell had got.
  await holdClose("panel", 160);
  const faded = await dock.evaluate(async (element) => {
    const shell = element.querySelector<HTMLElement>(":scope > [aria-hidden][inert]");
    if (!shell) throw new Error("No closing panel");
    const before = Number(getComputedStyle(shell).opacity);
    element.querySelector<HTMLElement>('button[title="Bots"]')?.click();
    await new Promise(requestAnimationFrame);
    const panel = element.querySelector("input[type=search]")?.parentElement?.parentElement;
    if (!panel) throw new Error("No panel");
    return { before, after: Number(getComputedStyle(panel).opacity) };
  });
  expect(faded.before).toBeLessThan(0.9);
  expect(Math.abs(faded.after - faded.before)).toBeLessThan(0.2);
  await settled();
  // A chat closing is never an empty box: only its whole shell fades.
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  const pm = dock.getByRole("region", { name: "pm", exact: true });
  await expect(pm).toBeVisible();
  await settled();
  await holdClose("chat", 150);
  const content = await dock.evaluate((element) => {
    const row = element.querySelector("[data-bot-row]")?.parentElement;
    const shell = row?.querySelector(":scope > [aria-hidden][inert]");
    if (!shell) throw new Error("No closing chat");
    return [...shell.children].map((child) => Number(getComputedStyle(child).opacity));
  });
  expect(content.length).toBeGreaterThan(0);
  for (const opacity of content) expect(opacity).toBe(1);
});

test("with reduced motion the row swaps without moving", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await team(page, ["pm", "scribe", "research"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  // Every frame, what the dock animates, from before each press until after it.
  await page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = seen;
    const tick = () => {
      // The dock's own motion, not the page's CSS transitions (a button's hover or press).
      for (const animation of document.getAnimations()) {
        if (animation instanceof CSSTransition || animation instanceof CSSAnimation) continue;
        const target = (animation.effect as KeyframeEffect).target;
        if (!target?.closest("[data-bot-dock]")) continue;
        for (const frame of (animation.effect as KeyframeEffect).getKeyframes())
          for (const key of Object.keys(frame))
            if (!["offset", "easing", "composite", "computedOffset"].includes(key)) seen.add(key);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await launcher.click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  await expect(dock.getByRole("region", { name: "pm", exact: true })).toBeVisible();
  await launcher.click();
  await dock.getByRole("button", { name: "scribe", exact: true }).click();
  await expect(dock.getByRole("region", { name: "scribe", exact: true })).toBeVisible();
  await launcher.click();
  await page.keyboard.press("Escape");
  await dock
    .getByRole("region", { name: "pm", exact: true })
    .getByRole("button", { name: "Close bot chats" })
    .click();
  await page.waitForTimeout(400);
  // Nothing moved: only opacity animated.
  expect(await page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen])).toEqual(
    ["opacity"],
  );
});

test("in a pane too narrow for a chat beside the rail, a chat takes the rail's place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 560, height: 800 });
  await team(page, ["pm", "scribe"]);
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  await launcher.click();
  await dock.getByRole("button", { name: "pm", exact: true }).click();
  const chat = dock.getByRole("region", { name: "pm", exact: true });
  await expect(chat).toBeVisible();
  // As before: the launcher is hidden behind the chat, whose way back is All bots.
  await expect(launcher).toBeHidden();
  await chat.getByRole("button", { name: "All bots" }).click();
  await expect(dock.getByRole("button", { name: "scribe", exact: true })).toBeVisible();
  await expect(chat).toBeHidden();
});

/** The dock, its launcher, and what to do with them, for the specs about pages below. */
function dockOf(page: Page) {
  const dock = page.getByRole("complementary", { name: "Bot chats" });
  const launcher = page.getByRole("button", { name: /^Bots(: |$)/ });
  const chat = (name: string) => dock.getByRole("region", { name, exact: true });
  // Nothing moving.
  const settled = () =>
    expect
      .poll(() =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter((a) => !(a instanceof CSSTransition) && !(a instanceof CSSAnimation)).length,
        ),
      )
      .toBe(0);
  const pick = async (name: string) => {
    await launcher.click();
    await dock.getByRole("button", { name, exact: true }).click();
  };
  const open = async (name: string) => {
    await pick(name);
    await expect(chat(name)).toBeVisible();
    await settled();
  };
  const go = (name: string | RegExp) =>
    page.locator("aside, nav").getByRole("button", { name, exact: true }).first().click();
  return { dock, launcher, chat, settled, pick, open, go };
}

test("in a channel a picked bot floats, and the channel stays", async ({ page }) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research"], "Studio", "pilot", messages, ["launch"]);
  const { dock, launcher, chat, open, pick, go } = dockOf(page);
  await go(/launch/);
  const composer = page.getByPlaceholder("Message #launch");
  await expect(composer).toBeVisible();
  await open("pm");
  await expect(composer).toBeVisible();
  await expect(launcher).toHaveAccessibleName("Bots: scribe and research");
  // Another joins it in the row, and neither is in the rail or the list.
  await open("scribe");
  await expect(chat("pm")).toBeVisible();
  await expect(composer).toBeVisible();
  await expect(launcher).toHaveAccessibleName("Bots: research");
  // From one's full chat, picking another switches the page, and Collapse is back in the channel.
  await chat("pm").getByRole("button", { name: "Expand", exact: true }).click();
  await expect(page.getByRole("button", { name: "Collapse", exact: true })).toBeVisible();
  await pick("research");
  await expect(page.getByPlaceholder("Message @research")).toBeVisible();
  await expect(dock.getByRole("region")).toHaveCount(0);
  await page.getByRole("button", { name: "Collapse", exact: true }).click();
  await expect(composer).toBeVisible();
  await expect(chat("research")).toBeVisible();
  await expect(chat("scribe")).toBeVisible();
});

test("each page keeps its own floating chats, back in order, size and place", async ({ page }) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research", "notes"], "Studio", "pilot", messages, [
    "launch",
    "support",
  ]);
  const { dock, chat, open, settled, go } = dockOf(page);
  const row = dock.locator("[data-bot-row]");
  const shown = () =>
    dock.getByRole("region").evaluateAll((list) =>
      list
        .filter((chat) => chat.checkVisibility())
        .map((chat) => ({
          name: chat.getAttribute("aria-label"),
          ...chat.getBoundingClientRect().toJSON(),
        })),
    );
  const names = async () => (await shown()).map((chat) => chat.name);
  await go("Tasks");
  for (const name of ["scribe", "pm", "notes"]) await open(name);
  // The middle one wider, and the row part way.
  const edge = await chat("pm").locator('[data-resize="w"]').boundingBox();
  if (!edge) throw new Error("No edge");
  await page.mouse.move(edge.x + edge.width / 2, edge.y + 200);
  await page.mouse.down();
  await page.mouse.move(edge.x - 60, edge.y + 200, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(edge.x + 150, edge.y + 200);
  await page.mouse.wheel(-90, 0);
  await expect.poll(() => row.evaluate((element) => element.scrollLeft)).toBe(-90);
  await page.waitForTimeout(300);
  await settled();
  const before = await shown();
  expect(before.map((chat) => chat.name)).toEqual(["scribe", "pm", "notes"]);
  // Gone on another page, which starts with none; every other page has its own.
  await go("Pull requests");
  await expect(dock.getByRole("region")).toHaveCount(0);
  await go(/launch/);
  await expect(page.getByPlaceholder("Message #launch")).toBeVisible();
  await expect(dock.getByRole("region")).toHaveCount(0);
  await open("research");
  await go(/support/);
  await expect(page.getByPlaceholder("Message #support")).toBeVisible();
  await expect(dock.getByRole("region")).toHaveCount(0);
  // Back on Tasks they are as they were from the first frame: nothing in the dock animates.
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const tick = () => {
      for (const animation of document.getAnimations()) {
        const target = (animation.effect as KeyframeEffect).target;
        if (
          !(animation instanceof CSSTransition) &&
          target?.closest("[data-bot-dock] [data-bot-row], [data-bot-dock] > [inert]")
        )
          seen.push(target.outerHTML.slice(0, 80));
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await go("Tasks");
  await expect(chat("pm")).toBeVisible();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  expect(await shown()).toEqual(before);
  await go(/launch/);
  await expect(chat("research")).toBeVisible();
  expect(await names()).toEqual(["research"]);
  // Only its own X puts one away, and only here.
  await chat("research").getByRole("button", { name: "Close bot chats" }).click();
  await go("Tasks");
  expect(await names()).toEqual(["scribe", "pm", "notes"]);
  await go(/launch/);
  await expect(page.getByPlaceholder("Message #launch")).toBeVisible();
  await expect(dock.getByRole("region")).toHaveCount(0);
});

test("the page never moves for floating chats or the Bots list", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 800 });
  await team(page, ["pm", "scribe", "research"], "Studio", "pilot", messages, ["launch"]);
  const { dock, launcher, chat, settled, go } = dockOf(page);
  const row = dock.locator("[data-bot-row]");
  // Every box in the page's content, but not the dock's, on every frame until `stop`: any that is
  // ever anywhere else than it was at first.
  const watch = () =>
    page.evaluate(() => {
      const boxes = new Map<Element, string>();
      const moved = new Set<string>();
      const read = (element: Element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [x, y, width, height].join(" ");
      };
      const all = [...document.querySelectorAll("[data-content-panel]:not([role=log]) *")];
      for (const element of all)
        if (!element.closest("[data-bot-dock]") && element.checkVisibility())
          boxes.set(element, read(element));
      let on = true;
      const tick = () => {
        for (const [element, box] of boxes)
          if (element.isConnected && read(element) !== box)
            moved.add(`${element.outerHTML.slice(0, 120)}: ${box} to ${read(element)}`);
        if (on) requestAnimationFrame(tick);
      };
      tick();
      Object.assign(window, {
        stop: () => {
          on = false;
          return { watched: boxes.size, moved: [...moved] };
        },
      });
    });
  const stop = () =>
    page.evaluate(() =>
      (window as unknown as { stop: () => { watched: number; moved: string[] } }).stop(),
    );
  const still = async (composer: Locator, column: Locator) => {
    await expect(launcher).toBeVisible();
    await settled();
    // Nothing of its own still arriving (its composer's controls, its last message).
    await page.waitForTimeout(500);
    const at = async () => [await composer.boundingBox(), await column.boundingBox()];
    const rest = await at();
    expect(rest.every((box) => box && box.width > 300)).toBe(true);
    await watch();
    for (const name of ["pm", "scribe", "research"]) {
      await launcher.click();
      await expect(dock.getByRole("searchbox", { name: "Search bots" })).toBeVisible();
      await settled();
      expect(await at()).toEqual(rest);
      await dock.getByRole("button", { name, exact: true }).click();
      await expect(chat(name)).toBeVisible();
      await settled();
      expect(await at()).toEqual(rest);
      // The chat is in the corner over its button, whatever input is behind it.
      const rail = await launcher.boundingBox();
      const floating = await chat(name).boundingBox();
      if (!floating || !rail) throw new Error("Chat or launcher missing");
      expect(Math.round(rail.y - (floating.y + floating.height))).toBe(12);
      // Two are there in full, with no fade; a third goes past the page's left edge.
      await expect(row.locator("..")).toHaveAttribute(
        "data-fade-start",
        String(name === "research"),
      );
    }
    for (const name of ["scribe", "pm", "research"]) {
      await chat(name).getByRole("button", { name: "Close bot chats" }).click();
      await settled();
      expect(await at()).toEqual(rest);
    }
    const { watched, moved } = await stop();
    expect(watched).toBeGreaterThan(20);
    expect(moved).toEqual([]);
  };
  await go(/launch/);
  const channel = page.locator("[data-team-conversation]").first();
  await expect(channel.getByText("Message number 29").first()).toBeVisible();
  await still(page.getByPlaceholder("Message #launch"), channel.getByRole("log").locator("> div"));

  // Tasks survive closing a project and follow its directory when reopened.
  const project = test.info().outputPath("project");
  // The test output directory lives inside the checkout. Keep the asynchronous
  // Changes count independent of the developer's working tree during measurement.
  execFileSync("git", ["init", "--quiet", project]);
  await seedProject(page, "Website", project);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  await page.getByRole("textbox", { name: "Message Codex" }).fill("Draft the release notes");
  const agent = page.getByLabel("Agent conversation");
  await agent.getByRole("button", { name: "Send message", exact: true }).click();
  const log = agent.getByRole("log");
  await expect(log).toContainText("Hello from Codex");
  await still(page.locator(".agent-composer-form"), log);
});

test("a swipe that starts between two chats scrolls the row, a press there the page's", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await team(page, ["pm", "scribe", "research"]);
  const { dock, chat, open, go } = dockOf(page);
  await go("Tasks");
  for (const name of ["pm", "scribe", "research"]) await open(name);
  const row = dock.locator("[data-bot-row]");
  const at = () => row.evaluate((element) => element.scrollLeft);
  const box = await chat("research").boundingBox();
  if (!box) throw new Error("No chat");
  const gap = { x: box.x - 6, y: box.y + box.height / 2 };
  await page.mouse.move(gap.x, gap.y + 1);
  await page.mouse.move(gap.x, gap.y);
  const behind = await page.evaluate(
    ({ x, y }) => !!document.elementFromPoint(x, y)?.closest("[data-bot-dock]"),
    gap,
  );
  expect(behind).toBe(false);
  await page.mouse.wheel(-50, 0);
  await expect.poll(at).toBe(-50);
  // The same swipe goes on, wherever the chats have got to under the pointer.
  await page.mouse.wheel(-50, 0);
  await expect.poll(at).toBe(-100);
  await page.waitForTimeout(400);
  // Up and down there is the page's.
  await page.mouse.move(gap.x + 120, gap.y);
  await page.mouse.wheel(200, 0);
  await expect.poll(at).toBe(0);
});

test("the Bots list's search takes focus with the app's own field focus", async ({ page }) => {
  await team(page, ["pm", "scribe"]);
  const { dock, launcher, settled, go } = dockOf(page);
  await go("Tasks");
  // Opened by keyboard, when a browser would draw its own ring.
  await launcher.focus();
  await page.keyboard.press("Enter");
  await settled();
  const search = dock.getByRole("searchbox", { name: "Search bots" });
  await expect(search).toBeFocused();
  const style = await search.evaluate((element) => {
    const { outlineStyle, borderTopWidth, boxShadow } = getComputedStyle(element);
    return { outlineStyle, borderTopWidth, boxShadow };
  });
  expect(style.outlineStyle).toBe("none");
  expect(style.borderTopWidth).toBe("1px");
  expect(style.boxShadow).toBe("none");
});

test("no chat rests cut a few pixels past the row's left edge, nor its shadow", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await team(page, ["pm", "scribe", "research"]);
  const { dock, launcher, chat, settled, open, go } = dockOf(page);
  await go("Tasks");
  for (const name of ["pm", "scribe"]) await open(name);
  const row = dock.locator("[data-bot-row]");
  const fade = row.locator("xpath=..");
  // How far the oldest chat is past the edge, and what is left between the newest and the end.
  const at = async () => {
    const [first, last, edge] = [
      await chat("pm").boundingBox(),
      await chat("scribe").boundingBox(),
      await row.boundingBox(),
    ];
    if (!first || !last || !edge) throw new Error("No row");
    return {
      past: edge.x - first.x,
      spare: edge.x + edge.width - last.x - last.width,
      apart: last.x - first.x - first.width,
    };
  };
  const pane = await dock.boundingBox();
  if (!pane) throw new Error("No pane");
  const aside = 1440 - pane.width;
  const width = async () => (await chat("pm").boundingBox())?.width ?? 0;
  // The pane both chats fit in beside the panel, to the pixel: margin, row, gap, panel, margin.
  const fits = Math.ceil(aside + 2 * (await width()) + 12 + 16 + 12 + 360 + 16);
  await launcher.click();
  await settled();
  for (const [over, past] of [
    [-20, 0],
    [0, 0],
    [4, 0],
    [7, 0],
    [12, 48],
    [30, 48],
    [47, 48],
    [70, 70],
  ] as const) {
    await page.setViewportSize({ width: fits - over, height: 900 });
    await expect
      .poll(async () => {
        const now = await at();
        return past ? Math.abs(now.past - past) <= 1.5 : now.past <= 1;
      })
      .toBe(true);
    await settled();
    const now = await at();
    // The newest is all there, and the two are as far apart as ever.
    expect(now.spare).toBeGreaterThanOrEqual(-1);
    expect(Math.abs(now.apart - 12)).toBeLessThanOrEqual(1);
    await expect(fade).toHaveAttribute("data-fade-start", String(past > 0));
    if (past)
      expect(await fade.evaluate((element) => element.style.getPropertyValue("--edge-start"))).toBe(
        "48px",
      );
  }
  // A swipe that stops with a few pixels cut goes on until the oldest is whole, or clear.
  const box = await chat("scribe").boundingBox();
  if (!box) throw new Error("No chat");
  await page.mouse.move(box.x + box.width / 2, box.y + 20);
  await page.mouse.wheel(-60, 0);
  await expect.poll(async () => Math.abs((await at()).past)).toBeLessThanOrEqual(1);
  await page.waitForTimeout(400);
  await page.mouse.wheel(32, 0);
  await expect.poll(async () => Math.abs((await at()).past - 48)).toBeLessThanOrEqual(1);
  // The shadow under the chats is gone by the edge: the strip there is the page's own.
  const edge = await row.boundingBox();
  if (!edge) throw new Error("No row");
  const strip = () =>
    page.screenshot({
      clip: { x: edge.x, y: edge.y + edge.height - 14, width: 1, height: 12 },
    });
  const shadowed = await strip();
  await dock.evaluate((element) => (element.style.visibility = "hidden"));
  const bare = await strip();
  expect(shadowed.equals(bare)).toBe(true);
});

test("a chat stays over the rail as a closed chat's face grows it", async ({ page }) => {
  await team(page, ["pm", "scribe", "research"]);
  const { chat, open, go, launcher, settled } = dockOf(page);
  await go("Tasks");
  const gap = async () => {
    const c = await chat("pm").boundingBox();
    const r = await launcher.boundingBox();
    return Math.round((r?.y ?? 0) - ((c?.y ?? 0) + (c?.height ?? 0)));
  };
  await open("pm");
  await open("scribe");
  await open("research");
  expect(await gap()).toBe(12);
  // Each face back in the rail makes it taller, and the row goes up with its top edge.
  for (const name of ["research", "scribe"]) {
    await chat(name).getByRole("button", { name: "Close bot chats" }).click();
    await settled();
    await expect.poll(gap).toBe(12);
  }
});

test("a held press on a chat's close button closes it while the Bots list is open", async ({
  page,
}) => {
  await team(page, ["pm", "scribe", "research"]);
  const { dock, chat, open, go, launcher, settled } = dockOf(page);
  await go("Tasks");
  await open("pm");
  await launcher.click();
  const list = dock.getByRole("button", { name: "scribe", exact: true });
  await expect(list).toBeVisible();
  await settled();
  // The list goes with the press, and the row slides as it does. A quick click is over before
  // the row has moved; a press held as a hand holds it is not.
  const x = chat("pm").getByRole("button", { name: "Close bot chats" });
  const box = await x.boundingBox();
  if (!box) throw new Error("Close button missing");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(chat("pm")).toBeHidden();
  await expect(list).toBeHidden();
});
