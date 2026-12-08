import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import {
  delegationPrompt,
  deleteBot as removeBot,
  seedSupervisorWorkspaces,
  sendToChat,
  setBotRole,
} from "./support/supervisor-fixture.ts";

/**
 * The original Supervisor drawn as its character in the package's default look (Supervisor body,
 * Yellow, Flat, face 01), as it is with nothing saved, drawn and `size` px square.
 */
async function expectSupervisorCharacter(mark: Locator, size: number) {
  await expect(mark).toHaveAttribute("data-bot-character", "supervisor");
  // A character out of sight does not draw until it is in view.
  await mark.scrollIntoViewIfNeeded();
  await expect(mark).toHaveCSS("width", `${size}px`);
  await expect(mark).toHaveCSS("height", `${size}px`);
  const character = mark.locator(".supervisor-character");
  await expect(character).toHaveAttribute("data-material-status", "ready", { timeout: 15000 });
  await expect(character).toHaveAttribute("data-body-shape", "supervisor");
  await expect(character).toHaveAttribute("data-palette", "yellow");
  await expect(character).toHaveAttribute("data-material", "solid");
  await expect(character).toHaveAttribute("data-face", "face-01");
}

/** Opens a bot's Overview panel unless it already shows (it opens with the page by default). */
async function openOverview(toggle: Locator) {
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
}

test("a bot is created from the sidebar and keeps a chat of its own beside the Supervisor", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  // What the page sends to answer a request, to read how a dismissal names its control, and to
  // make or change a bot, to read what it saves.
  const sent: string[] = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", (frame) => {
      if (
        typeof frame.payload === "string" &&
        /"respond"|"create-bot"|"update-bot"/.test(frame.payload)
      )
        sent.push(frame.payload);
    }),
  );
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  const name = `Reviewer ${String(Date.now()).slice(-5)}`;
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New bot" });
  const create = dialog.getByRole("button", { name: "Create", exact: true });
  // The name says what it is only by its placeholder, and Create waits for a name.
  await expect(dialog.getByPlaceholder("Name", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "Role" })).toHaveCount(0);
  await expect(create).toBeDisabled();
  // Four name picks, shortcuts for naming: each puts its word in Name, replacing what is there,
  // with the field focused and the word selected. None is ever chosen.
  const nameField = dialog.getByRole("textbox", { name: "Name", exact: true });
  const choices = dialog.getByRole("group", { name: "Name picks" }).getByRole("button");
  await expect(choices).toHaveText(["Engineer", "Designer", "Reviewer", "Writer"]);
  const selection = () =>
    nameField.evaluate((input: HTMLInputElement) =>
      input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
    );
  await choices.filter({ hasText: "Designer" }).click();
  await expect(nameField).toHaveValue("Designer");
  await expect(nameField).toBeFocused();
  expect(await selection()).toBe("Designer");
  await expect(create).toBeEnabled();
  await nameField.fill("Something of my own");
  await choices.filter({ hasText: "Reviewer" }).click();
  await expect(nameField).toHaveValue("Reviewer");
  expect(await selection()).toBe("Reviewer");
  for (const choice of await choices.all()) {
    await expect(choice).not.toHaveAttribute("aria-pressed");
    await expect(choice).toHaveAttribute("data-variant", "outline");
  }
  // Typing replaces the selected word.
  await page.keyboard.type(name);
  await expect(nameField).toHaveValue(name);
  await create.click();
  await expect(dialog).toHaveCount(0);
  // Create sends no role, and the new bot has none.
  const made = sent.find((frame) => frame.includes('"create-bot"'));
  expect(made).toContain(`"name":"${name}"`);
  expect(made).not.toContain('"role"');

  // The new bot opens: its name titles the page. Without a role, its empty chat greets with its
  // name alone, offers only "Type your own", and its row is one line.
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const row = page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name, exact: true });
  await expect(page.locator("[data-bot-welcome]")).toHaveText(`Hi, I'm ${name}.`);
  await expect(page.getByRole("list", { name: "Quick actions" }).getByRole("button")).toHaveText([
    "Type your own",
  ]);
  await expect(row.locator("[data-bot-detail]")).toHaveCount(0);
  // A role in its own words, as another client may have saved it.
  await setBotRole("ws://127.0.0.1:7429/ws", name, "reviews changes and reports problems");
  await expect(page.locator("[data-bot-welcome]")).toHaveText(
    `Hi, I'm ${name}. Reviews changes and reports problems.`,
  );
  await expect(row).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Supervisor", exact: true })).not.toHaveAttribute(
    "aria-current",
  );
  // Every Bots row starts with a 36px character, still, centred on the row: the Supervisor's in
  // its default look, and each bot's own, with its name beside it.
  const supervisorRow = page.getByRole("button", { name: "Supervisor", exact: true });
  const supervisorMark = supervisorRow.locator('[data-bot-character="supervisor"]');
  await expectSupervisorCharacter(supervisorMark, 36);
  const mark = row.locator(`[data-bot-character] .supervisor-character`);
  await expect(mark).toHaveAttribute("data-material-status", "ready");
  await expect(row.locator("[data-bot-character]")).toHaveCSS("width", "36px");
  await expect(row.locator("[data-bot-character]")).toHaveCSS("height", "36px");
  // The character fills its box exactly, never set on the line's baseline.
  expect(await row.locator("[data-bot-character] .supervisor-character").boundingBox()).toEqual(
    await row.locator("[data-bot-character]").boundingBox(),
  );
  // With nothing said yet, its name alone, centred beside the character; the rows line up.
  await expect(row.locator("[data-bot-detail]")).toHaveCount(0);
  const centre = (box: { y: number; height: number } | null) => (box ? box.y + box.height / 2 : 0);
  const left = (box: { x: number } | null) => box?.x ?? 0;
  const [botMarkBox, botNameBox, supMarkBox, supNameBox] = [
    await row.locator("[data-bot-character]").boundingBox(),
    await row.locator("[data-bot-row-name]").boundingBox(),
    await supervisorMark.boundingBox(),
    await supervisorRow.locator("[data-bot-row-name]").boundingBox(),
  ];
  expect(Math.abs(centre(botNameBox) - centre(botMarkBox))).toBeLessThanOrEqual(1);
  expect(Math.abs(left(botMarkBox) - left(supMarkBox))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(left(botNameBox) - left(supNameBox))).toBeLessThanOrEqual(0.5);
  // Each row is the character and the row's padding: 49px at the 13px root.
  for (const each of await page.locator("[data-bot-row]").all())
    expect(Math.round((await each.boundingBox())?.height ?? 0)).toBe(49);
  // Its avatar and name sit at the left of the page's header, its own character at 28px, no
  // taller than the header's own controls; with nothing waiting there is no Needs you line. No
  // avatar floats over its chat.
  const header = page.locator("header [data-bot-title]");
  await expect(header).toContainText(name);
  await expect(header.locator("[data-bot-character]")).toHaveCount(1);
  await expect(header.locator("[data-bot-name]")).toHaveText(name);
  await expect(header.locator("[data-bot-character]")).toHaveCSS("width", "28px");
  await expect(header.locator("[data-bot-character] .supervisor-character")).toHaveAttribute(
    "data-state",
    "idle",
  );
  expect(
    (await header.locator("[data-bot-character]").boundingBox())?.height ?? 99,
  ).toBeLessThanOrEqual(
    (await page.locator("#supervisor-overview-toggle").boundingBox())?.height ?? 0,
  );
  await expect(header.locator("[data-bot-needs-you]")).toHaveCount(0);
  await expect(page.locator("[data-bot-header]")).toHaveCount(0);
  const [bar, title] = [
    await page.locator("header").first().boundingBox(),
    await header.boundingBox(),
  ];
  expect(bar && title && title.x - bar.x).toBeLessThan(24);
  await expect(page.getByRole("heading", { level: 1, name })).toHaveClass(/sr-only/);
  // Before anything is said its row is one line: its role is not a second line.
  await expect(row.locator("[data-bot-detail]")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Bots", exact: true })).toBeVisible();
  const bot = page.getByTestId("supervisor-page");
  // Its empty chat opens with its welcome, in its own message style, in place of the start heading.
  const welcome = bot.locator("[data-bot-welcome]");
  await expect(welcome).toHaveText(`Hi, I'm ${name}. Reviews changes and reports problems.`);
  await expect(bot.getByText("What should we build?")).toHaveCount(0);
  // A custom role has no quick actions of its own, only "Type your own", which focuses the composer.
  const actions = bot.getByRole("list", { name: "Quick actions" }).getByRole("button");
  await expect(actions).toHaveText(["Type your own"]);

  // Its chat is a Supervisor chat of its own.
  await chooseProvider(page);
  await actions.first().click();
  await expect(bot.getByRole("textbox", { name: "Message Codex", exact: true })).toBeFocused();
  await bot.getByRole("textbox", { name: "Message Codex", exact: true }).fill("Bot first message");
  await bot.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(bot.getByRole("log")).toContainText("Bot first message");
  // The welcome was never sent, and goes once the chat has a message.
  await expect(welcome).toHaveCount(0);
  await expect(bot.getByRole("list", { name: "Quick actions" })).toHaveCount(0);
  await expect(bot.getByRole("log")).not.toContainText("Hi, I'm");
  // Nothing floats over its chat, so the timeline keeps no room for it at the top.
  const log = bot.getByRole("log");
  await expect(log).not.toHaveAttribute("style", /padding-top/);
  // Once it has said something, the second line is its last message.
  await expect(row.locator("[data-bot-detail]")).toBeVisible({ timeout: 20000 });
  // The name is larger and heavier than the message, in the normal text colour, the message in
  // the muted one; hovered or selected, only the row's background changes.
  const looks = () =>
    row.evaluate((button) => {
      const style = (el: Element | null) => {
        const css = el ? getComputedStyle(el) : null;
        return { size: css?.fontSize, weight: css?.fontWeight, color: css?.color };
      };
      const probe = document.createElement("span");
      probe.style.color = "var(--foreground)";
      const muted = document.createElement("span");
      muted.style.color = "var(--muted-foreground)";
      document.body.append(probe, muted);
      const colors = {
        foreground: getComputedStyle(probe).color,
        muted: getComputedStyle(muted).color,
      };
      probe.remove();
      muted.remove();
      return {
        name: style(button.querySelector("[data-bot-row-name]")),
        detail: style(button.querySelector("[data-bot-detail]")),
        colors,
      };
    });
  const selectedLooks = await looks();
  // The name one size up the app's scale (14px), the message 12px.
  expect(selectedLooks.name).toEqual({
    size: "14px",
    weight: "500",
    color: selectedLooks.colors.foreground,
  });
  expect(selectedLooks.detail).toEqual({
    size: "12px",
    weight: "400",
    color: selectedLooks.colors.muted,
  });
  // The two lines together stand centred on the character, in a row no taller than before.
  const [nameLine, detailLine, rowMark] = [
    await row.locator("[data-bot-row-name]").boundingBox(),
    await row.locator("[data-bot-detail]").boundingBox(),
    await row.locator("[data-bot-character]").boundingBox(),
  ];
  const lines = ((nameLine?.y ?? 0) + (detailLine?.y ?? 0) + (detailLine?.height ?? 0)) / 2;
  expect(Math.abs(lines - ((rowMark?.y ?? 0) + (rowMark?.height ?? 0) / 2))).toBeLessThanOrEqual(1);
  expect(Math.round((await row.boundingBox())?.height ?? 0)).toBe(49);
  await page.getByRole("button", { name: "Supervisor", exact: true }).click();
  await row.hover();
  const hoverLooks = await looks();
  expect(hoverLooks.name).toEqual(selectedLooks.name);
  expect(hoverLooks.detail).toEqual(selectedLooks.detail);
  await page.mouse.move(0, 0);
  const restLooks = await looks();
  expect(restLooks.name).toEqual(selectedLooks.name);
  expect(restLooks.detail).toEqual(selectedLooks.detail);
  await row.click();
  await expect(row.locator("[data-bot-detail]")).not.toHaveText(
    "reviews changes and reports problems",
  );

  // The original Supervisor is still there, with neither the bot's role nor its conversation.
  await page.getByRole("button", { name: "Supervisor", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Supervisor" })).toBeVisible();
  await expect(page.getByTestId("supervisor-page")).not.toContainText("Bot first message");
  await expect(page.getByText(/reviews changes and reports problems/i)).toHaveCount(0);

  // Coming back, and after a reload, the bot's conversation is where it was left.
  await row.click();
  await expect(page.getByRole("log")).toContainText("Bot first message");
  await page.reload();
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("log")).toContainText("Bot first message");
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Its avatar (or its name) opens its settings: the live character and its name, and Save once
  // the name or look changed. Its role is not shown, and saving keeps it.
  await page
    .locator("[data-bot-title]")
    .getByRole("button", { name: `${name} settings` })
    .click();
  const settings = page.getByRole("dialog", { name });
  await expect(settings.locator("[data-bot-preview] .supervisor-character")).toHaveCount(1);
  const save = settings.getByRole("button", { name: "Save", exact: true });
  await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(name);
  await expect(settings).not.toContainText("reviews changes and reports problems");
  const picks = settings.getByRole("group", { name: "Name picks" }).getByRole("button");
  for (const pick of await picks.all()) await expect(pick).not.toHaveAttribute("aria-pressed");
  await expect(save).toBeDisabled();
  // A pick replaces the name, which is a change; back to its own name, there is none.
  await picks.filter({ hasText: "Writer" }).click();
  await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Writer");
  await expect(save).toBeEnabled();
  await settings.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await expect(save).toBeDisabled();
  const renamed = `${name} B`;
  await settings.getByRole("textbox", { name: "Name", exact: true }).fill(renamed);
  await save.click();
  await expect(settings).toHaveCount(0);
  // The role it had goes back with the new name, unchanged.
  const changed = sent.find((frame) => frame.includes('"update-bot"'));
  expect(changed).toContain(`"name":"${renamed}"`);
  expect(changed).toContain('"role":"reviews changes and reports problems"');
  // The new name shows in its sidebar row, its header and its title.
  await expect(
    page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: renamed, exact: true }),
  ).toBeVisible();
  await expect(page.locator("[data-bot-title] [data-bot-name]")).toHaveText(renamed);
  await expect(page.getByRole("heading", { level: 1, name: renamed })).toBeAttached();

  // Its question block names it, not its agent.
  await bot
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please ask me a question");
  await bot.getByRole("button", { name: "Send message", exact: true }).click();
  const block = page.locator("[data-pending-input]");
  await expect(block.locator("h3")).toHaveText(`${renamed} needs your input`, { timeout: 20000 });
  await expect(block).toHaveAccessibleName(`${renamed} needs your input`);
  // Asked about it by name, the Supervisor reads its waiting question, read-only, and recommends
  // a reply rather than handing the question to it.
  await page.getByRole("button", { name: "Supervisor", exact: true }).click();
  const supervisor = page.getByTestId("supervisor-page");
  const ask = supervisor.getByRole("textbox", { name: "Message Codex", exact: true });
  await ask.fill(`@${renamed.slice(0, 6)}`);
  await page
    .getByRole("listbox", { name: "Mention" })
    .getByRole("option", { name: renamed })
    .click();
  await ask.pressSequentially("how should I reply?");
  await supervisor.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(supervisor.getByRole("log")).toContainText(
    `${renamed} asks: "Which color?" I recommend answering it.`,
    { timeout: 20000 },
  );
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: renamed, exact: true })
    .click();
  await expect(block.locator("h3")).toHaveText(`${renamed} needs your input`);
  // Dismissed with its own button, which says so and how it was pressed, for the daemon's log.
  await block.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(block).toHaveCount(0);
  await expect
    .poll(() => sent.find((frame) => frame.includes('"decision":"decline"')))
    .toContain('"source":"chat Dismiss button, mouse click"');

  // The original Supervisor keeps its large avatar centred over its chat, at 40px: its character
  // in the default look, which opens its settings.
  await page.getByRole("button", { name: "Supervisor", exact: true }).click();
  await expect(page.locator("[data-bot-title]")).toHaveCount(0);
  await expectSupervisorCharacter(
    page.locator('[data-bot-header] [data-bot-character="supervisor"]'),
    40,
  );
  await expect(
    page.locator("[data-bot-header]").getByRole("button", { name: "Supervisor settings" }),
  ).toHaveCount(1);
});

test("a bot's work marks its chats, fills its Overview and names it as the sender", async ({
  page,
}) => {
  test.setTimeout(90000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await expect(page.getByTestId("supervisor-page")).toBeVisible();
    const name = `Engineer ${String(Date.now()).slice(-5)}`;
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New bot" });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    // An existing bot with a role, which the dialog no longer sets.
    await setBotRole("ws://127.0.0.1:7429/ws", name, "Engineer");

    // An Engineer's welcome and its quick actions; one fills the composer and sends nothing.
    const start = page.getByTestId("supervisor-page");
    await expect(start.locator("[data-bot-welcome]")).toContainText(
      `Hi, I'm ${name}. I build features and fix bugs`,
    );
    await chooseProvider(page);
    const quick = start.getByRole("list", { name: "Quick actions" }).getByRole("button");
    await expect(quick).toHaveText([
      "Fix a bug",
      "Build a small feature",
      "Add tests for a file",
      "Type your own",
    ]);
    await quick.filter({ hasText: "Fix a bug" }).click();
    const field = start.getByRole("textbox", { name: "Message Codex", exact: true });
    await expect(field).toHaveValue("Fix a bug");
    await expect(field).toBeFocused();
    // Nothing was sent: the chat is still empty, its welcome at the top of the timeline.
    await expect(start.locator("[data-chat-welcome] [data-bot-welcome]")).toBeVisible();
    await expect(start.getByRole("log").locator(".mobile-user-bubble")).toHaveCount(0);
    await field.fill("");

    // The bot sends work to the three fixture chats.
    const bot = page.getByTestId("supervisor-page");
    await bot.getByRole("textbox", { name: "Message Codex", exact: true }).fill(delegationPrompt);
    await bot.getByRole("button", { name: "Send message", exact: true }).click();

    // Each chat it sent work to carries its icon on its sidebar row; others carry none.
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const workerRow = (id: string) => sidebar.locator(`[data-agent-id="${id}"]`);
    for (const id of [cleanup.tests, cleanup.ui, cleanup.notes])
      await expect(workerRow(id).locator(`[data-chat-owner="${name}"]`)).toBeVisible({
        timeout: 20000,
      });
    await expect(sidebar.locator(`[data-chat-owner="${name}"]`)).toHaveCount(3);
    // On a chat row the mark is too small for eyes: its body alone, filled with its own colour,
    // in the same box and place its flat shape had, before the time.
    const ownerMark = workerRow(cleanup.notes).locator(`[data-chat-owner="${name}"]`);
    const silhouette = ownerMark.locator("[data-bot-silhouette]");
    const look = page.locator(`[data-bot-row] [data-bot-character] .supervisor-character`).last();
    await expect(silhouette).toHaveAttribute(
      "data-bot-silhouette",
      (await look.getAttribute("data-body-shape")) ?? "",
    );
    await expect(silhouette).toHaveAttribute(
      "data-palette",
      (await look.getAttribute("data-palette")) ?? "",
    );
    await expect(silhouette.locator("path").first()).toHaveAttribute("fill-opacity", "1");
    await expect(silhouette.locator("svg > *")).toHaveCount(1);
    const [ownerBox, markBox] = [
      await ownerMark.boundingBox(),
      await ownerMark.locator('[role="img"]').boundingBox(),
    ];
    expect(markBox?.width).toBeCloseTo(9.75, 1);
    expect(markBox?.height).toBeCloseTo(9.75, 1);
    expect(ownerBox?.width).toBeCloseTo(9.75, 1);

    // The approval Game QA waits on is posted in the bot's own chat.
    await expect(bot.getByRole("log").getByText("Needs your approval").first()).toBeVisible();
    await expect(bot.getByRole("log")).toContainText("Game QA");

    // Its page is selected, so its sidebar row shows no count and no dot: the header has it.
    const row = sidebar.getByRole("button", { name, exact: true });
    await expect(row.getByLabel(/need you/)).toHaveCount(0);
    await expect(row.locator('[data-row-state="attention"], [data-row-state="done"]')).toHaveCount(
      0,
    );
    // Its header says the same, and its Needs you line opens the review, which asks this bot.
    // Right after its name in the page's header.
    const header = page.locator("[data-bot-title]");
    await expect(header.locator("[data-bot-needs-you]")).toHaveText("1 needs you");
    // In the normal text colour after a yellow dot: yellow text is too faint on a light page.
    await expect(header.locator("[data-bot-needs-you]")).toHaveClass(/text-foreground/);
    await expect(header.locator("[data-bot-needs-you] > span.bg-warning")).toHaveCount(1);
    await header.locator("[data-bot-needs-you]").click();
    const card = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(card.getByRole("status")).toHaveText("Needs you 1 of 1");
    await expect(card).toContainText("Game QA");
    // A dialog in the middle of the window, over the dimmed page.
    await expect(page.locator('[data-slot="dialog-overlay"]')).toBeVisible();
    const middle = async () => {
      const [box, window] = [await card.boundingBox(), page.viewportSize()];
      return !!box && !!window && Math.abs(box.x + box.width / 2 - window.width / 2) < 1;
    };
    await expect.poll(middle).toBe(true);
    await expect(card.getByRole("button", { name: "Ask Supervisor" })).toHaveCount(0);
    await card.getByRole("button", { name: `Ask ${name}`, exact: true }).click();
    await expect(card).toHaveCount(0);
    const composer = bot.getByRole("textbox", { name: "Message Codex", exact: true });
    await expect(composer).toBeFocused();
    await expect(bot.getByRole("button", { name: /Game QA/ }).first()).toBeVisible();
    await composer.fill("");
    await openOverview(page.locator("#supervisor-overview-toggle"));
    const overview = page.getByRole("complementary", { name: "Overview" });
    for (const chat of ["Game QA", "HUD polish", "Release editor"])
      await expect(overview).toContainText(chat);
    await expect(overview.getByRole("region", { name: "Needs you" })).toContainText("Game QA");
    // Its workspace chats keep their workspace's icon: no character in their rows.
    await expect(overview.locator("li [data-bot-character]")).toHaveCount(0);
    // A Needs you row opens the same dialog.
    await overview
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 30, y: 12 } });
    await expect(card.getByRole("status")).toHaveText("Needs you 1 of 1");
    // The same dialog, in the same place.
    await expect.poll(middle).toBe(true);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);

    // The original Supervisor has no Overview panel: a Chat | Board switch shows every bot's
    // work in place of its chat, and back. The current view is always the selected one.
    await page.getByRole("button", { name: "Supervisor", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Supervisor" })).toBeAttached();
    await expect(page.getByRole("complementary", { name: "Overview" })).toHaveCount(0);
    await expect(page.locator("#supervisor-overview-toggle")).toHaveCount(0);
    const views = page.getByRole("tablist", { name: "Supervisor view" });
    const chatTab = views.getByRole("tab", { name: "Chat" });
    const boardButton = views.getByRole("tab", { name: /^Kanban/ });
    await expect(chatTab).toHaveAttribute("aria-selected", "true");
    await expect(boardButton).toHaveAttribute("aria-selected", "false");
    await expect(page.locator("header [data-bot-title]")).toHaveCount(0);
    await boardButton.click();
    await expect(boardButton).toHaveAttribute("aria-selected", "true");
    await expect(chatTab).toHaveAttribute("aria-selected", "false");
    // Whose board it is: the Supervisor's avatar and name at the header's left.
    await expect(page.locator("header [data-bot-title]")).toHaveText("Supervisor");
    await expectSupervisorCharacter(
      page.locator('header [data-bot-title] [data-bot-character="supervisor"]'),
      28,
    );
    const board = page.locator("[data-board]");
    const column = (title: string) => board.locator(`[data-board-column="${title}"]`);
    await expect(column("Needs you").getByRole("heading", { name: "Needs you" })).toBeVisible();
    for (const title of ["In progress", "Done"])
      await expect(column(title).getByRole("heading", { name: title })).toBeVisible();
    const qa = column("Needs you").locator("[data-board-card]").filter({ hasText: "Game QA" });
    await expect(qa).toContainText(name);
    await expect(qa.locator("[data-bot-character]")).toHaveCount(1);
    // Card marks are 16px: a bot's own character, still, or the Supervisor's avatar.
    await expect(qa.locator("[data-bot-character] .supervisor-character")).toHaveAttribute(
      "data-material-status",
      "ready",
    );
    for (const avatar of await board.locator("[data-board-card] [data-bot-character]").all()) {
      await expect(avatar).toHaveCSS("width", "16px");
      await expect(avatar).toHaveCSS("height", "16px");
    }
    await expect(qa.getByRole("button", { name: "Allow once" })).toBeVisible();
    await expect(page.locator("[data-bot-header]")).toBeHidden();
    // A Needs you card opens the Needs you review.
    await qa.getByRole("button", { name: "Review Game QA" }).click();
    await expect(page.getByRole("dialog", { name: "Review Needs you item" })).toBeVisible();
    await page.keyboard.press("Escape");
    // Clicking the selected view again keeps it.
    await boardButton.click();
    await expect(board).toBeVisible();
    await chatTab.click();
    await expect(board).toHaveCount(0);
    await expect(chatTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("[data-bot-header]")).toBeVisible();
    await expect(page.locator("header [data-bot-title]")).toHaveCount(0);

    // A second bot sending work to the same chats does not list them: each chat is in one
    // Overview only, its owner's, and counts only there.
    const second = `Writer ${String(Date.now()).slice(-5)}`;
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    const again = page.getByRole("dialog", { name: "New bot" });
    await again.getByRole("textbox", { name: "Name", exact: true }).fill(second);
    await again.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: second })).toBeVisible();
    await chooseProvider(page);
    // Its "@" list has the bots, then the chats, each under its heading; it is not in it itself.
    const message = bot.getByRole("textbox", { name: "Message Codex", exact: true });
    await message.fill("@");
    const menu = page.getByRole("listbox", { name: "Mention" });
    await expect(menu.getByText("Bots", { exact: true })).toBeVisible();
    await expect(menu.getByText("Chats", { exact: true })).toBeVisible();
    const headings = await menu.evaluate((list) =>
      [...list.querySelectorAll("[data-mention-heading]")]
        .map((el) => ({ text: el.textContent, top: el.getBoundingClientRect().top }))
        .sort((a, b) => a.top - b.top)
        .map((h) => h.text),
    );
    // The list stacks upward from the message, so the bots, first, sit nearest it.
    expect(headings).toEqual(["Chats", "Bots"]);
    // Each heading is pinned while its group scrolls, so in a short list both stay readable.
    // Room for the bots (earlier specs leave some) and a few chats above them.
    await menu.evaluate((list) => {
      const bots = list.querySelector('[data-mention-heading="Bots"]')?.parentElement;
      (list as HTMLElement).style.maxHeight = `${(bots?.offsetHeight ?? 0) + 90}px`;
    });
    const inView = () =>
      menu.evaluate((list) => {
        const box = list.getBoundingClientRect();
        return [...list.querySelectorAll<HTMLElement>("[data-mention-heading]")]
          .filter((heading) => {
            const at = heading.getBoundingClientRect();
            // On top of whatever row is under it.
            const top = document.elementFromPoint(at.left + 20, at.top + at.height / 2);
            return at.top >= box.top - 1 && at.bottom <= box.bottom + 1 && heading.contains(top);
          })
          .map((heading) => heading.dataset["mentionHeading"])
          .sort();
      });
    await expect.poll(inView).toEqual(["Bots", "Chats"]);
    // Scrolled partway up through the chats, the Chats heading stays at the top.
    await menu.evaluate((list) => list.scrollBy(0, -60));
    await expect.poll(inView).toContain("Chats");
    const pinnedTop = await menu.evaluate(
      (list) =>
        (list.querySelector('[data-mention-heading="Chats"]')?.getBoundingClientRect().top ?? 0) -
        list.getBoundingClientRect().top,
    );
    expect(pinnedTop).toBeLessThan(2);
    await menu.evaluate((list) => {
      (list as HTMLElement).style.maxHeight = "";
      list.scrollTo(0, 0);
    });
    await expect(menu.getByRole("option", { name: name })).toBeVisible();
    await expect(menu.getByRole("option", { name: "Supervisor" })).toBeVisible();
    await expect(menu.getByRole("option", { name: second })).toHaveCount(0);
    // Typing filters both groups; one with no match goes with its heading.
    await message.fill("@Game");
    await expect(menu.getByText("Bots", { exact: true })).toHaveCount(0);
    await expect(menu.getByRole("option", { name: /Game QA/ })).toBeVisible();
    await message.fill(`@${name.slice(0, 6)}`);
    await expect(menu.getByText("Chats", { exact: true })).toHaveCount(0);
    // A bot is never a chat: neither it nor the bot this chat is offers itself under Chats.
    await message.fill("@");
    const chats = menu.locator('[data-mention-heading="Chats"]').locator("..");
    await expect(chats.getByRole("option", { name: name })).toHaveCount(0);
    await expect(chats.getByRole("option", { name: second })).toHaveCount(0);
    await message.fill(`@${name.slice(0, 6)}`);
    // Its own character, still, at 16px, in the icon box every option has: the row keeps the
    // height a chat's row has.
    const botOption = menu.getByRole("option", { name: name });
    await expect(botOption.locator("[data-bot-character]")).toHaveCSS("width", "16px");
    const botRowHeight = (await botOption.boundingBox())?.height;
    await message.fill("@Game");
    expect((await menu.getByRole("option", { name: /Game QA/ }).boundingBox())?.height).toBe(
      botRowHeight,
    );
    await message.fill(`@${name.slice(0, 6)}`);
    await menu.getByRole("option", { name: name }).click();
    await expect(message).toHaveValue(`@${name} `);
    // In the message, its "@" shows the bot's avatar, as its chip will once sent.
    // In the box, as wide as the "@" it covers, so the words never move.
    const typed = bot.locator("[data-mention-marks] [data-bot-character]");
    await expect(typed).toBeVisible();
    await expect(typed).toHaveCSS("width", "13.5px");
    // Centred on the "@" it covers, never dropped to the line's baseline.
    const [coverBox, drawn] = [
      await typed.locator("xpath=..").boundingBox(),
      await typed.locator(".supervisor-character").boundingBox(),
    ];
    expect(
      Math.abs(
        (coverBox?.y ?? 0) +
          (coverBox?.height ?? 0) / 2 -
          ((drawn?.y ?? 0) + (drawn?.height ?? 0) / 2),
      ),
    ).toBeLessThanOrEqual(1);
    await message.pressSequentially("please look");
    await bot.getByRole("button", { name: "Send message", exact: true }).click();
    // Its chip carries the bot's avatar, so it reads differently from a chat's.
    const chip = bot.getByRole("log").locator(`[data-mention="${name}"]`);
    // At 16px, in the chip's 20px height.
    await expect(chip.locator("[data-bot-character]")).toHaveCSS("width", "16px");
    await expect(chip.locator("[data-bot-character] .supervisor-character")).toHaveAttribute(
      "data-material-status",
      "ready",
    );
    expect((await chip.boundingBox())?.height).toBe(20);
    // Mentioning a bot hands it the request; its reply comes back here as a result notice.
    await expect(bot.getByRole("log")).toContainText(`I asked ${name}.`);
    // It is the Finished row a worker's result uses: the asked bot's avatar and name in place of
    // the workspace and chat, "Finished", and the reply quoted under it with its copy button.
    const result = bot.getByRole("log").getByRole("article", { name: `${name} finished` });
    await expect(result).toBeVisible({ timeout: 20000 });
    // Its mark, 16px, centred on the line in the box the workspace image would take.
    const handoffMark = result.locator("[data-handoff-bot]");
    await expect(handoffMark.locator("[data-bot-character]")).toHaveCSS("width", "16px");
    expect((await handoffMark.boundingBox())?.width).toBeCloseTo(11.375, 1);
    await expect(result.getByText("Finished", { exact: true })).toBeVisible();
    await expect(result).toContainText("Hello from Codex");
    await expect(result.getByRole("button", { name: "Copy quote" })).toBeVisible();
    await expect(bot.getByRole("log")).not.toContainText("finished your request");
    await expect(bot.getByRole("log")).not.toContainText("’s reply:");
    await message.fill(delegationPrompt);
    await bot.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(bot.getByRole("log")).toContainText("Game QA", { timeout: 20000 });
    const secondOverview = page.getByRole("complementary", { name: "Overview" });
    if (!(await secondOverview.isVisible()))
      await openOverview(page.getByRole("button", { name: /^Overview/ }));
    await expect(secondOverview).toBeVisible();
    for (const chat of ["Game QA", "HUD polish", "Release editor"])
      await expect(secondOverview).not.toContainText(chat);
    await expect(
      page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: second, exact: true })
        .getByLabel(/need you/),
    ).toHaveCount(0);
    await expect(sidebar.locator(`[data-chat-owner="${second}"]`)).toHaveCount(0);
    await expect(row.getByLabel("1 need you")).toBeVisible();
    // What waits is in a chat it owns (Game QA's approval), not its own conversation: the yellow
    // dot still stands beside the count.
    const waitingDot = row.locator('[data-row-state="attention"] > span');
    await expect(waitingDot).toHaveClass(/bg-warning/);
    const [dotBox, countBox] = [
      await waitingDot.boundingBox(),
      await row.getByLabel("1 need you").boundingBox(),
    ];
    expect(dotBox && countBox && countBox.x - (dotBox.x + dotBox.width)).toBeLessThan(16);
    // The original Supervisor's row counts the team, the same approval among it: its yellow dot
    // stands beside its count too.
    const team = sidebar.locator('[data-bot-row="supervisor"]');
    await expect(team.locator("[data-bot-count]")).toHaveAttribute("data-bot-count", "needs-you");
    await expect(team.locator('[data-row-state="attention"] > span')).toHaveClass(/bg-warning/);
    // Both stand on the name line, centred on it.
    const nameBox = await row.locator("[data-bot-row-name]").boundingBox();
    const across = (box: { y: number; height: number } | null) =>
      box ? box.y + box.height / 2 : 0;
    expect(Math.abs(across(dotBox) - across(nameBox))).toBeLessThanOrEqual(1);
    expect(Math.abs(across(countBox) - across(nameBox))).toBeLessThanOrEqual(1);

    // In the asked bot's own chat, the request is labelled as coming from the asking bot.
    await sidebar.getByRole("button", { name, exact: true }).click();
    await expect(bot.getByRole("log").getByText("please look", { exact: true })).toBeVisible();
    await expect(bot.getByRole("log").getByText(`From ${second}`, { exact: true })).toBeVisible();

    // In a chat they sent work to, each message names its bot as the sender.
    await workerRow(cleanup.notes).click();
    const sent = page.getByRole("log").getByText("Check the release notes", { exact: true });
    await expect(sent).toHaveCount(2);
    // Each bot's message names that bot.
    await expect(page.getByRole("log").getByText(`From ${name}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("log").getByText(`From ${second}`, { exact: true })).toBeVisible();
    await expect(page.getByRole("log").getByText("From Supervisor", { exact: true })).toHaveCount(
      0,
    );

    // On the Supervisor's board, the hand-off between the two bots shows both, asker first, and
    // opens the bot that was asked.
    // A hand-off that waits on the person sits in Needs you, and the Board's badge counts it:
    // its count is always the column's. Here the asked bot's chat still waits on an approval.
    const botId = (label: string) =>
      page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: label, exact: true })
        .getAttribute("data-bot-id");
    const [asker, asked] = [await botId(second), await botId(name)];
    const now = new Date().toISOString();
    const waiting = crypto.randomUUID();
    const saved = await fetch("http://127.0.0.1:7429/e2e/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: "handoff:" + waiting,
        value: {
          id: waiting,
          askerId: asker,
          askerSessionId: crypto.randomUUID(),
          askedId: asked,
          askedSessionId: crypto.randomUUID(),
          chain: [asker, asked],
          title: "Check the scores",
          status: "in progress",
          createdAt: now,
          updatedAt: now,
        },
      }),
    });
    expect(saved.ok).toBe(true);
    // One a daemon restart ended.
    const ended = crypto.randomUUID();
    const failed = await fetch("http://127.0.0.1:7429/e2e/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: "handoff:" + ended,
        value: {
          id: ended,
          askerId: asker,
          askerSessionId: crypto.randomUUID(),
          askedId: asked,
          askedSessionId: crypto.randomUUID(),
          chain: [asker, asked],
          title: "Tidy the notes in /Users/someone/.concors-bots/painter/notes.md",
          status: "failed",
          error:
            "Daemon restarted. Check the target chat before sending another instruction.\nMore detail",
          createdAt: now,
          updatedAt: now,
        },
      }),
    });
    expect(failed.ok).toBe(true);
    // One that named a file inside a workspace, done.
    const repeat = crypto.randomUUID();
    const named = await fetch("http://127.0.0.1:7429/e2e/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: "handoff:" + repeat,
        value: {
          id: repeat,
          askerId: asker,
          askerSessionId: crypto.randomUUID(),
          askedId: asked,
          askedSessionId: crypto.randomUUID(),
          chain: [asker, asked],
          title: `Create REPEAT.md at ${cleanup.directory}/star-catcher/REPEAT.md`,
          status: "done",
          createdAt: now,
          updatedAt: now,
        },
      }),
    });
    expect(named.ok).toBe(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Supervisor" })).toBeAttached();
    await page.getByRole("tab", { name: /^Kanban/ }).click();
    const needs = page.locator('[data-board-column="Needs you"] [data-board-card]');
    // What it waits on is a Needs you card of its own; the hand-off stays in progress.
    await expect(
      page.locator('[data-board-column="In progress"] [data-board-card="handoff"]', {
        hasText: "Check the scores",
      }),
    ).toHaveCount(1);
    await expect(needs.filter({ hasText: "Game QA" })).toHaveCount(1);
    await expect(page.locator("[data-board-needs-count]")).toHaveText(String(await needs.count()));
    // A failed hand-off is in Done, marked Failed as Overview marks a failed row, with its reason
    // on one line.
    const endedCard = page.locator('[data-board-column="Done"] [data-board-card="handoff"]', {
      hasText: "Tidy the notes",
    });
    await expect(endedCard).toHaveCount(1);
    await expect(endedCard.locator("[data-board-failed]")).toHaveText("Failed");
    await expect(endedCard.locator("[data-board-failed]")).toHaveClass(/text-destructive/);
    // Its reason in plain words, never the raw error.
    await expect(endedCard).toContainText("Stopped unexpectedly");
    await expect(endedCard).not.toContainText("Daemon restarted");
    // A path in a card's title is as short as on its second line: outside a workspace, the last
    // two parts only.
    await expect(endedCard).toContainText("Tidy the notes in painter/notes.md");
    // Inside a workspace, from its folder down: never the bare name, which would repeat itself.
    await expect(
      page.locator('[data-board-card="handoff"]', { hasText: "Create REPEAT.md at" }),
    ).toContainText("Create REPEAT.md at star-catcher/REPEAT.md");
    await expect(endedCard).not.toContainText("/Users/");
    await expect(endedCard).not.toContainText("More detail");
    const handoff = page
      .locator('[data-board-column="Done"] [data-board-card="handoff"]', { hasText: "please look" })
      .first();
    await expect(handoff).toContainText("please look");
    // Under the request, what the asked bot replied to it.
    await expect(handoff).toContainText("Hello from Codex");
    await expect(handoff.locator("[data-bot-character]")).toHaveCount(2);
    await expect(handoff).toContainText(new RegExp(`${second}.*${name}`));
    await handoff.getByRole("button", { name: `Open ${name}` }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();

    // A bot's own approval, on its own turn in its own chat, counts with its chats' everywhere:
    // its row, its header, its Overview, and the Supervisor's Kanban Needs you column.
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: second, exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: second })).toBeAttached();
    await message.fill("Please approve the haiku write");
    await bot.getByRole("button", { name: "Send message", exact: true }).click();
    const secondRow = page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: second, exact: true });
    await expect(page.locator("[data-bot-needs-you]")).toHaveText("1 needs you", {
      timeout: 20000,
    });
    await expect(secondRow.getByLabel(/need you/)).toHaveCount(0);
    // In its own chat, the file in its own folder reads by its name, its whole path on hover.
    const block = page.locator("[data-pending-input]");
    await expect(block).toContainText("Writehaiku.txt");
    await expect(block).not.toContainText("supervisor-");
    await expect(block.getByText("haiku.txt", { exact: true })).toHaveAttribute(
      "title",
      /^\/.*\/supervisor-[^/]+\/haiku\.txt$/,
    );
    // One number on the page: the header's. Overview's button carries none.
    await expect(page.locator("#supervisor-overview-toggle")).toHaveAccessibleName(/^Overview/);
    await expect(page.locator("#supervisor-overview-toggle .rounded-full")).toHaveCount(0);
    await openOverview(page.locator("#supervisor-overview-toggle"));
    await expect(
      page
        .getByRole("complementary", { name: "Overview" })
        .getByRole("region", { name: "Needs you" }),
    ).toContainText(`${second}nowNeeds your approvalWrite`);
    // Its own conversation's row is in no workspace: the bot's character, still, 16px, where a
    // workspace chat's row has its folder icon.
    const secondId = await secondRow.getAttribute("data-bot-id");
    const ownRow = page
      .getByRole("complementary", { name: "Overview" })
      .getByRole("region", { name: "Needs you" })
      .locator("li")
      .filter({ hasText: second });
    const ownMark = ownRow.locator(`[data-bot-character="${secondId}"]`);
    await expect(ownMark).toHaveCSS("width", "16px");
    await expect(ownMark).toHaveAttribute("data-motion", "still");
    await expect(ownMark.locator(".supervisor-character")).toHaveAttribute(
      "data-material-status",
      "ready",
      { timeout: 15000 },
    );
    await page.getByRole("button", { name: "Supervisor", exact: true }).click();
    // Another page selected, its row shows its header's number.
    await expect(secondRow.getByLabel("1 need you")).toBeVisible();
    await page.getByRole("tab", { name: /^Kanban/ }).click();
    const own = needs.filter({ hasText: second });
    await expect(own).toHaveCount(1);
    // A file in its own folder reads from inside it: the folder's name is only its ID.
    await expect(own).toContainText("Write haiku.txt");
    await expect(own).not.toContainText("supervisor-");
    await expect(own.getByRole("button", { name: "Allow once" })).toBeVisible();
    // The badge is the column, and the column is every bot's count added up.
    const total = async () => {
      let sum = 0;
      for (const label of await sidebar.locator("span[aria-label$=' need you']").all())
        sum += Number((await label.getAttribute("aria-label"))?.split(" ")[0] ?? 0);
      return sum;
    };
    await expect.poll(total).toBe(await needs.count());
    await expect(page.locator("[data-board-needs-count]")).toHaveText(String(await needs.count()));
    // Allowing it from the board clears it everywhere.
    await own.getByRole("button", { name: "Allow once" }).click();
    await expect(needs.filter({ hasText: second })).toHaveCount(0);
    await expect(secondRow.getByLabel(/need you/)).toHaveCount(0);

    // A hand-off that waits on the person is one card under Needs you: the request it came from
    // as its title, both bots, and what it waits on, answered there.
    await secondRow.click();
    await expect(page.getByRole("heading", { level: 1, name: second })).toBeAttached();
    await message.fill(`@${name.slice(0, 6)}`);
    await menu.getByRole("option", { name }).click();
    await message.pressSequentially("Please approve the deploy");
    await bot.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(bot.getByRole("log")).toContainText(`I asked ${name}.`, { timeout: 20000 });
    await page.getByRole("button", { name: "Supervisor", exact: true }).click();
    await page.getByRole("tab", { name: /^Kanban/ }).click();
    // Writer's "Check the scores" request to it is still open, so this one is the same request
    // repeated: one card, under the first request's words.
    const asking = needs.filter({ hasText: "Check the scores" });
    await expect(asking).toHaveCount(1, { timeout: 20000 });
    await expect(asking).toHaveAttribute("data-board-card", "handoff");
    await expect(asking.locator("[data-bot-character]")).toHaveCount(2);
    await expect(asking).toContainText(new RegExp(`${second}.*${name}`));
    // What it waits on: the asked bot's own approval.
    await expect(asking).toContainText("echo test");
    await expect(
      page.locator("[data-board-card]", { hasText: "Please approve the deploy" }),
    ).toHaveCount(0);
    await expect(page.locator("[data-board-card]", { hasText: "Check the scores" })).toHaveCount(1);
    await expect(page.locator("[data-board-needs-count]")).toHaveText(String(await needs.count()));
    // Clicking it opens the review on that item.
    await asking.getByRole("button", { name: "Review Check the scores" }).click();
    const reviewed = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(reviewed).toContainText("echo test");
    // Under its title, both bots, as on the card.
    const both = reviewed.locator("[data-overview-review-owner]");
    await expect(both.locator("[data-bot-character]")).toHaveCount(2);
    await expect(both).toContainText(new RegExp(`${second}.*${name}`));
    // Its explanation, from the asked bot's own approval and the hand-off that led to it.
    await expect(reviewed.locator("[data-overview-review-explanation]")).toContainText(
      `${name} is waiting on you`,
    );
    await page.keyboard.press("Escape");
    await expect(reviewed).toHaveCount(0);
    await asking.getByRole("button", { name: "Allow once" }).click();
    await expect(asking).toHaveCount(0);
    await expect(
      page.locator('[data-board-column="Done"] [data-board-card="handoff"]', {
        hasText: "Check the scores",
      }),
    ).toHaveCount(1, { timeout: 20000 });
  } finally {
    await cleanup();
  }
});

test("a bot's header character blinks and glances, never shows its work, and keeps still with Reduce Motion", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const name = `Blinker ${String(Date.now()).slice(-5)}`;
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New bot" });
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();
  const character = page.locator("[data-bot-title] [data-bot-character] .supervisor-character");
  await expect(character).toHaveAttribute("data-material-status", "ready");
  // What each match's eyes and body draw, sampled every 100ms for `ms`: the most different
  // pictures any one of them showed.
  const pictures = (selector: string, ms: number) =>
    page.evaluate(
      async ({ selector, ms }) => {
        const seen = new Map<Element, Set<string>>();
        const end = performance.now() + ms;
        while (performance.now() < end) {
          for (const el of document.querySelectorAll(selector)) {
            const set = seen.get(el) ?? new Set<string>();
            set.add(
              `${el.querySelector("svg")?.innerHTML ?? ""}|${el.querySelector("canvas")?.toDataURL() ?? ""}`,
            );
            seen.set(el, set);
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return Math.max(0, ...[...seen.values()].map((set) => set.size));
      },
      { selector, ms },
    );
  const title = "[data-bot-title] [data-bot-character] .supervisor-character";
  const rows = "[data-bot-row] [data-bot-character] .supervisor-character";
  // Idle, its eyes move (blinks, glances); the sidebar's characters never do.
  const [headerMoves, rowsMove] = await Promise.all([pictures(title, 6000), pictures(rows, 6000)]);
  expect(headerMoves).toBeGreaterThan(1);
  expect(rowsMove).toBe(1);
  // While it works, it stays idle: the chat's character shows the work, not the header.
  await chooseProvider(page);
  const bot = page.getByTestId("supervisor-page");
  await bot.getByRole("textbox", { name: "Message Codex", exact: true }).fill("Please hold");
  await bot.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(bot.locator("[data-bot-group] [data-acting]")).toBeVisible();
  await expect(character).toHaveAttribute("data-state", "idle");
  // Seen from elsewhere, its row shows its spinner while it works.
  await page.getByRole("button", { name: "Supervisor", exact: true }).click();
  await expect(
    page
      .locator("[data-bot-row]")
      .filter({ has: page.locator(`button[aria-label="${name}"]`) })
      .locator('[data-row-state="working"]'),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name, exact: true })
    .click();
  // With Reduce Motion on, nothing moves.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  expect(await pictures(title, 4000)).toBe(1);
  await bot.getByRole("button", { name: "Interrupt agent", exact: true }).click();
});

test("the Supervisor's header says what needs you and opens the review on the oldest", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const header = page.locator("[data-bot-header]");
  await expect(header.locator("[data-bot-name]")).toHaveText("Supervisor");
  // It counts the whole team, so what other tests left waiting counts too.
  const line = header.locator("[data-bot-needs-you]");
  const shown = async () =>
    (await line.count()) ? Number((await line.textContent())?.split(" ")[0]) : 0;
  const before = await shown();
  // No header bar and no line: the chat runs to the top of the page, the avatar at its top with
  // a small gap, and the bar's controls float over it.
  const bar = page.locator("header[data-floating-title-bar]");
  await expect(bar).toHaveCount(1);
  await expect(bar).toHaveCSS("border-bottom-color", "rgba(0, 0, 0, 0)");
  const [barBox, pageBox, avatarBox] = [
    await bar.boundingBox(),
    await start.boundingBox(),
    await header.locator("[data-bot-mark]").boundingBox(),
  ];
  expect(barBox && pageBox && Math.abs(pageBox.y - barBox.y)).toBeLessThan(1);
  expect(pageBox && avatarBox && avatarBox.y - pageBox.y).toBeLessThanOrEqual(10);
  // A short fade over the chat's column only: the page's colour at the very top, gone 56px down,
  // ending about the avatar's foot and above the name card's lower half. The name card keeps its
  // own surface and shadow.
  const fade = header.locator("[data-bot-header-column]");
  await expect(fade).toHaveCSS("background-image", /linear-gradient/);
  const [fadeBox, nameCard, messages] = [
    await fade.boundingBox(),
    await header.locator("[data-bot-name]").locator("..").boundingBox(),
    await start.getByRole("log").locator("> div").first().boundingBox(),
  ];
  expect(fadeBox && pageBox && Math.abs(fadeBox.y - pageBox.y)).toBeLessThan(1);
  expect(fadeBox && Math.abs(fadeBox.height - 56)).toBeLessThan(1);
  expect(
    fadeBox && avatarBox && Math.abs(fadeBox.y + fadeBox.height - (avatarBox.y + avatarBox.height)),
  ).toBeLessThanOrEqual(10);
  expect(fadeBox && nameCard && fadeBox.y + fadeBox.height < nameCard.y + nameCard.height / 2).toBe(
    true,
  );
  expect(fadeBox && messages && Math.abs(fadeBox.x - messages.x)).toBeLessThan(1);
  expect(fadeBox && messages && Math.abs(fadeBox.width - messages.width)).toBeLessThan(1);
  expect(fadeBox && pageBox && fadeBox.width).toBeLessThan(pageBox?.width ?? 0);
  await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(header.locator("[data-bot-name]").locator("..")).not.toHaveCSS("box-shadow", "none");
  await expect(header.locator("[data-bot-name]").locator("..")).toHaveClass(/bg-popover/);
  // It floats over the chat, so text behind it is blurred, as behind a tooltip.
  await expect(header.locator("[data-bot-name]").locator("..")).toHaveCSS(
    "backdrop-filter",
    /blur\(/,
  );
  // The Supervisor's own approval, on its own turn, is its count's.
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  await expect.poll(shown, { timeout: 20000 }).toBe(before + 1);
  const total = before + 1;
  // The same number the Kanban's Needs you column holds, the one number on that page: the
  // switch carries none, and the header there is the Supervisor's avatar and name only.
  await expect(page.locator("[data-supervisor-switch] .rounded-full")).toHaveCount(0);
  const switchAt = await page.locator("[data-supervisor-switch]").boundingBox();
  await page.getByRole("tab", { name: "Kanban" }).click();
  // The Kanban keeps its header bar and its line; the switch stands where it stood.
  await expect(page.locator("header[data-floating-title-bar]")).toHaveCount(0);
  expect(await page.locator("[data-supervisor-switch]").boundingBox()).toEqual(switchAt);
  await expect(page.locator('[data-board-column="Needs you"] [data-board-card]')).toHaveCount(
    total,
  );
  await expect(page.locator("[data-board-needs-count]")).toHaveText(String(total));
  await expect(page.getByRole("tab", { name: "Kanban" })).toHaveAccessibleName("Kanban");
  await expect(page.locator("[data-bot-title] [data-bot-name]")).toHaveText("Supervisor");
  await expect(page.locator("[data-bot-title] [data-bot-needs-you]")).toHaveCount(0);
  await page.getByRole("tab", { name: "Chat" }).click();
  // Under its name, centred under the large avatar.
  const [avatar, text] = [
    await header.locator("[data-bot-mark]").boundingBox(),
    await line.boundingBox(),
  ];
  expect(
    avatar && text && Math.abs(avatar.x + avatar.width / 2 - (text.x + text.width / 2)),
  ).toBeLessThan(1);
  expect(avatar && text && text.y > avatar.y + avatar.height).toBe(true);
  // It opens the review on the chat page, on the oldest item, and steps through every item to
  // the newest: the Supervisor's own approval.
  await line.click();
  const card = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(card.getByRole("status")).toHaveText(`Needs you 1 of ${total}`);
  await expect(page.locator("[data-board]")).toHaveCount(0);
  const next = card.getByRole("button", { name: "Next item" });
  for (let i = 2; i <= total; i++) {
    await next.click();
    await expect(card.getByRole("status")).toHaveText(`Needs you ${i} of ${total}`);
  }
  await expect(next).toBeDisabled();
  // Its short title, no "Approve:" and no path; under it, whose it is. Its own item, so no chat
  // line; in the box, the file, the full path only in the tooltip.
  await expect(card.getByRole("heading")).toHaveText("Write haiku.txt");
  await expect(card.locator("[data-overview-review-owner]")).toHaveText("Supervisor");
  await expect(card.getByRole("link")).toHaveCount(0);
  const file = card.locator("[data-overview-review-details] p[title]");
  // Its own folder's name is only its ID: the file reads from inside it.
  await expect(file).toHaveText("haiku.txt");
  await expect(file).toHaveAttribute("title", /^\/.*\/haiku\.txt$/);
  expect(await card.evaluate((el) => el.innerText)).not.toMatch(/\/(Users|tmp|var|private)\//);
  // The order: title, whose it is, the request, then the answers.
  const tops = await card.evaluate((el) =>
    [
      "h3",
      "[data-overview-review-owner]",
      "[data-overview-review-details]",
      "[data-overview-review-actions]",
    ].map((selector) => el.querySelector(selector)?.getBoundingClientRect().top ?? -1),
  );
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  await card.getByRole("button", { name: "Allow once" }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(shown).toBe(before);
});

test("the Supervisor's character is 16px or more on the chat rows it owns", async ({ page }) => {
  test.setTimeout(60000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws");
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    // Where a bot's mark is 12px, the shape alone, the Supervisor's is its character at 16px.
    const owned = sidebar
      .locator(`[data-agent-id="${cleanup.notes}"]`)
      .locator('[data-chat-owner="Supervisor"] [data-bot-character="supervisor"]');
    await expect(owned).toBeVisible({ timeout: 20000 });
    await expectSupervisorCharacter(owned, 16);
  } finally {
    await cleanup();
  }
});

test("chats the person started stay off the board until a bot sends them work", async ({
  page,
}) => {
  test.setTimeout(90000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  const sub = `Level QA ${String(Date.now()).slice(-5)}`;
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const qa = sidebar.locator(`[data-agent-id="${cleanup.tests}"]`);
    // Game QA waits on an approval, but only the person has used it: no avatar on its row, still
    // its dot, and on no board and in no count.
    await expect(qa).toBeVisible();
    await expect(qa.locator("[data-chat-owner]")).toHaveCount(0);
    await expect(qa.getByRole("img", { name: /^Agent status/ })).toBeVisible();
    const supervisorRow = sidebar.getByRole("button", { name: "Supervisor", exact: true });
    // Its page is selected, so its header, not its row, counts.
    const line = page.locator("[data-bot-header] [data-bot-needs-you]");
    const before = (await line.count()) ? Number((await line.textContent())?.split(" ")[0]) : 0;
    const views = page.getByRole("tablist", { name: "Supervisor view" });
    await views.getByRole("tab", { name: /^Kanban/ }).click();
    const board = page.locator("[data-board]");
    await expect(board).toBeVisible();
    for (const chat of ["Game QA", "HUD polish", "Release editor"])
      await expect(board.locator("[data-board-card]", { hasText: chat })).toHaveCount(0);

    // Once the Supervisor sends them work, they are the Supervisor's, on the board under it.
    await views.getByRole("tab", { name: "Chat" }).click();
    const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
    await composer.fill(delegationPrompt);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(qa.locator('[data-chat-owner="Supervisor"]')).toBeVisible({ timeout: 20000 });
    await expect(line).toHaveText(new RegExp(`^${before + 1} needs? you$`));
    await expect(supervisorRow.getByLabel(/need you/)).toHaveCount(0);
    await views.getByRole("tab", { name: /^Kanban/ }).click();
    const card = board.locator("[data-board-card]", { hasText: "Game QA" });
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Supervisor");
    await expectSupervisorCharacter(card.locator('[data-bot-character="supervisor"]'), 16);

    // A sub chat the Supervisor starts is the Supervisor's from the start.
    await views.getByRole("tab", { name: "Chat" }).click();
    await composer.fill(`Start a sub chat named ${sub}`);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(start.getByRole("log")).toContainText(`I started ${sub}.`, { timeout: 20000 });
    await views.getByRole("tab", { name: /^Kanban/ }).click();
    const subCard = board.locator("[data-board-card]", { hasText: sub });
    await expect(subCard).toHaveCount(1, { timeout: 20000 });
    await expectSupervisorCharacter(subCard.locator('[data-bot-character="supervisor"]'), 16);
    await views.getByRole("tab", { name: "Chat" }).click();
  } finally {
    await cleanup();
  }
});

test("a question card on the board answers from the Needs you review", async ({ page }) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  // The Supervisor's own question, on its own turn.
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please ask me a question");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-bot-header] [data-bot-needs-you]")).toBeVisible({
    timeout: 20000,
  });
  // In its own chat, its question block names it, not its agent.
  await expect(page.locator("[data-pending-input] h3")).toHaveText("Supervisor needs your input");
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  const card = page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    .filter({ hasText: "Which color?" });
  await expect(card).toHaveCount(1);
  // Answer, the size of an approval's Allow once, then asking the Supervisor at the right edge.
  const answer = card.getByRole("button", { name: "Answer", exact: true });
  await expect(answer).toHaveAttribute("data-size", "xs");
  await expect(answer).toHaveAttribute("data-variant", "default");
  const ask = card.getByRole("button", { name: "Ask Supervisor", exact: true });
  const [cardBox, answerBox, askBox] = [
    await card.boundingBox(),
    await answer.boundingBox(),
    await ask.boundingBox(),
  ];
  expect(answerBox && askBox && askBox.x > answerBox.x + answerBox.width).toBe(true);
  expect(cardBox && askBox && cardBox.x + cardBox.width - (askBox.x + askBox.width)).toBeLessThan(
    16,
  );
  // Asking about it names the bot's own conversation in the message, by the bot's avatar.
  await ask.click();
  const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
  await expect(composer).toHaveValue(/^@\S/);
  await expect(start.locator("[data-mention-marks] [data-bot-character]")).toBeVisible();
  // On an opaque cover, so the "@" under it never shows through the avatar.
  const cover = start.locator("[data-mention-marks] [data-bot-character]").locator("../..");
  expect(
    await cover.evaluate((el) => {
      const [, , , alpha = "1"] = getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? [];
      return Number(alpha);
    }),
  ).toBe(1);
  await composer.fill("");
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  await answer.click();
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(dialog.getByRole("heading")).toHaveText("Which color?");
  await dialog.getByRole("radio").first().click();
  await dialog.getByRole("button", { name: "Submit answer" }).click();
  await expect(card).toHaveCount(0);
  // The dialog moves on to anything else that waits (other specs share the daemon).
  if (await dialog.count()) await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // The answer reaches the chat.
  await page.getByRole("tab", { name: /^Chat/ }).click();
  await expect(start.getByRole("log")).toContainText("Blue");
});

test("a request repeated while the first is open runs once, and a bot's own failure counts", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const stamp = String(Date.now()).slice(-5);
  const create = async (name: string) => {
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New bot" });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();
    await chooseProvider(page);
  };
  const [asked, asker] = [`Holder ${stamp}`, `Repeater ${stamp}`];
  await create(asked);
  await create(asker);
  const bot = page.getByTestId("supervisor-page");
  const message = bot.getByRole("textbox", { name: "Message Codex", exact: true });
  const mention = async () => {
    await message.fill(`@${asked.slice(0, 6)}`);
    await page
      .getByRole("listbox", { name: "Mention" })
      .getByRole("option", { name: asked })
      .click();
    await message.pressSequentially("Please hold");
    await bot.getByRole("button", { name: "Send message", exact: true }).click();
  };
  await mention();
  await expect(bot.getByRole("log")).toContainText(`I asked ${asked}.`, { timeout: 20000 });
  // The same request again while the first is open: told so, and not sent a second time.
  await mention();
  await expect(bot.getByRole("log")).toContainText(`${asked} is already working on this request.`, {
    timeout: 20000,
  });
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: asked, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: asked })).toBeAttached();
  await expect(bot.getByRole("log").getByText("Please hold", { exact: true })).toHaveCount(1);
  await bot.getByRole("button", { name: "Interrupt agent", exact: true }).click();

  // Its own failed turn, which happens while the person is elsewhere (a failure seen as it
  // happens needs nothing), counts as its own item and shows failed on the board.
  const name = asked;
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: asker, exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1, name: asker })).toBeAttached();
  await message.fill(`@${asked.slice(0, 6)}`);
  await page.getByRole("listbox", { name: "Mention" }).getByRole("option", { name: asked }).click();
  await message.pressSequentially("Please fail now");
  await bot.getByRole("button", { name: "Send message", exact: true }).click();
  // Its own failure is its count's, in red: a failure is all that waits on it.
  const row = page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name, exact: true });
  await expect(row.getByLabel("1 failed")).toBeVisible({ timeout: 20000 });
  // On the Supervisor's board, a Needs you card worded as Overview words a failed row, with
  // asking the bot itself at the right.
  await page.getByRole("button", { name: "Supervisor", exact: true }).click();
  await expect(row.getByLabel("1 failed")).toBeVisible();
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  const needs = page.locator('[data-board-column="Needs you"] [data-board-card]');
  const card = needs.filter({ hasText: name }).and(page.locator('[data-session-card="failed"]'));
  await expect(card).toHaveCount(1);
  await expect(card.locator("[data-session-word]")).toHaveText("Failed");
  await expect(card.locator("[data-session-word]")).toHaveClass(/text-destructive/);
  // In plain words, never the raw error ("Fixture failure" from the test provider).
  await expect(card.locator("[data-session-line]")).toHaveText("Something went wrong");
  await expect(card).not.toContainText("Fixture failure");
  // Red is for failures: its sidebar dot is red, where a question's or an approval's is yellow.
  await expect(row.locator('[data-row-state="failed"] > span')).toHaveClass(/bg-destructive/);
  const ask = card.getByRole("button", { name: `Ask ${name}`, exact: true });
  await expect(ask).toBeVisible();
  // Trying again is the card's own action, at the left, with asking at the right.
  const again = card.getByRole("button", { name: "Try again", exact: true });
  await expect(again).toBeVisible();
  const [againBox, askBox] = [await again.boundingBox(), await ask.boundingBox()];
  expect(againBox && askBox && againBox.x < askBox.x).toBe(true);
  // Every count agrees: the badge is the column's.
  await expect(page.locator("[data-board-needs-count]")).toHaveText(String(await needs.count()));
  // Asking it opens its page, ready to type. Its failure is then seen, as any chat's is when
  // opened, so it no longer waits.
  await ask.click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();
  await expect(message).toBeFocused();
  await expect(row.getByLabel(/need you|failed/)).toHaveCount(0);
  // Its chat's red error line says it in the same plain words, the error itself behind the
  // chevron as a step row keeps its output.
  const problem = bot.locator("[data-chat-error]");
  await expect(problem.getByRole("button")).toHaveText("Something went wrong");
  await expect(problem).not.toContainText("Fixture failure");
  await problem.getByRole("button").click();
  await expect(problem.getByRole("button")).toHaveAttribute("aria-expanded", "true");
  await expect(problem).toContainText("Fixture failure");

  // A failed hand-off tried again, from its card and from the Needs you review: the request goes
  // to the asked bot again, the item leaves Needs you as it starts, and the counts follow.
  const fail = async (request: string) => {
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name: asker, exact: true })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: asker })).toBeAttached();
    await message.fill(`@${asked.slice(0, 6)}`);
    await page
      .getByRole("listbox", { name: "Mention" })
      .getByRole("option", { name: asked })
      .click();
    await message.pressSequentially(request);
    await bot.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(row.getByLabel("1 failed")).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "Supervisor", exact: true }).click();
    await page.getByRole("tab", { name: /^Kanban/ }).click();
    await expect(card).toHaveCount(1);
  };
  const tried = async (request: string) => {
    await expect(card).toHaveCount(0);
    await expect(row.getByLabel(/need you|failed/)).toHaveCount(0);
    // The badge is the column's count, and has none to show at none.
    const badge = page.locator("[data-board-needs-count]");
    await expect
      .poll(async () => ((await badge.count()) ? Number(await badge.textContent()) : 0))
      .toBe(await needs.count());
    await page
      .getByRole("navigation", { name: "Primary" })
      .getByRole("button", { name, exact: true })
      .click();
    const log = bot.getByRole("log");
    await expect(log.getByText(request, { exact: true })).toHaveCount(2);
    await expect(log).toContainText("Worked this time.", { timeout: 20000 });
  };
  await fail("Please fail once, card");
  await card.getByRole("button", { name: "Try again", exact: true }).click();
  await tried("Please fail once, card");
  await fail("Please fail once, review");
  await card.getByRole("button", { name: /^Review / }).click();
  const review = page.getByRole("dialog", { name: "Review Needs you item" });
  const actions = review.locator("[data-overview-review-actions]");
  const [retryBox, askAt] = [
    await actions.getByRole("button", { name: "Try again", exact: true }).boundingBox(),
    await actions.getByRole("button", { name: /^Ask / }).boundingBox(),
  ];
  expect(retryBox && askAt && retryBox.x < askAt.x).toBe(true);
  await actions.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(review).toHaveCount(0);
  await tried("Please fail once, review");
});

test("Chat and Kanban switch with the Supervisor's avatar gliding between centre and header", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const views = page.getByRole("tablist", { name: "Supervisor view" });
  await expect(views.getByRole("tab")).toHaveText(["Chat", /^Kanban/]);
  await expectSupervisorCharacter(
    page.locator('[data-bot-header] [data-bot-character="supervisor"]'),
    40,
  );
  // Clicks a view and records the gliding avatar on every frame for 400ms: its box, and whether
  // it shows the character (a picture of it with something drawn) or, failing that, the flat
  // avatar's eyes.
  const glide = (view: string) =>
    page.evaluate(async (view) => {
      const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) =>
        t.textContent?.startsWith(view),
      );
      tab?.click();
      const frames: ({ width: number; top: number; eyes: boolean } | null)[] = [];
      const begun = performance.now();
      while (performance.now() - begun < 400) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const avatar = document.querySelector("[data-kanban-glide]");
        const box = avatar?.getBoundingClientRect();
        // Read once per picture: reading it every frame would slow the glide it measures.
        const read = window as Window & { glideDrawn?: WeakMap<Element, boolean> };
        read.glideDrawn ??= new WeakMap();
        let drawn = avatar ? read.glideDrawn.get(avatar) : false;
        if (avatar instanceof HTMLCanvasElement && drawn === undefined && avatar.width) {
          const pixels = avatar
            .getContext("2d")
            ?.getImageData(0, 0, avatar.width, avatar.height).data;
          drawn = false;
          for (let i = 3; pixels && i < pixels.length && !drawn; i += 4)
            drawn = (pixels[i] ?? 0) > 0;
          read.glideDrawn.set(avatar, drawn);
        }
        frames.push(box ? { width: box.width, top: box.top, eyes: !!drawn } : null);
      }
      return frames;
    }, view);
  interface Frame {
    width: number;
    top: number;
    eyes: boolean;
  }
  const flight = (frames: (Frame | null)[]) => frames.filter((frame): frame is Frame => !!frame);
  const ends = (frames: Frame[]) => {
    const [first, last] = [frames[0], frames.at(-1)];
    if (!first || !last) throw new Error("The avatar did not glide");
    return { first, last };
  };
  // To Kanban: from the large centred character (40px) at the top of the chat into the header
  // beside its name (28px), where it comes to rest.
  const up = flight(await glide("Kanban"));
  expect(up.length).toBeGreaterThan(3);
  const climb = ends(up);
  expect(climb.first.width).toBeGreaterThan(36);
  expect(climb.last.width).toBeLessThan(30);
  const resting = await page.locator("[data-bot-title] [data-bot-mark]").boundingBox();
  expect(resting && Math.abs(climb.last.top - resting.y)).toBeLessThan(2);
  // Smoothly: it only ever shrinks on the way.
  expect(up.every((frame, i) => i === 0 || frame.width <= (up[i - 1]?.width ?? 0) + 0.5)).toBe(
    true,
  );
  // The character is there all the way: never a blank frame.
  expect(up.every((frame) => frame.eyes)).toBe(true);
  // Then it is gone, and the header's own avatar, which blinks too, is showing.
  await expect(page.locator("[data-kanban-glide]")).toHaveCount(0);
  await expect(page.locator("[data-board]")).toBeVisible();
  await expect(page.locator("[data-glide-leaving]")).toHaveCount(0);
  const header = page.locator("[data-bot-title] [data-bot-mark]");
  await expect(header).toHaveCSS("visibility", "visible");
  await expectSupervisorCharacter(header, 28);
  // Back to Chat: the same way down.
  const down = flight(await glide("Chat"));
  expect(down.length).toBeGreaterThan(3);
  const fall = ends(down);
  expect(fall.first.width).toBeLessThan(30);
  expect(fall.last.width).toBeGreaterThan(36);
  expect(down.every((frame) => frame.eyes)).toBe(true);
  await expect(page.locator("[data-kanban-glide]")).toHaveCount(0);
  await expect(page.locator("[data-board]")).toHaveCount(0);
  await expect(page.locator("[data-bot-header] [data-bot-mark]")).toHaveCSS(
    "visibility",
    "visible",
  );
  // With Reduce Motion on, the switch is instant: nothing glides or fades.
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(flight(await glide("Kanban"))).toHaveLength(0);
  await expect(page.locator("[data-glide-leaving]")).toHaveCount(0);
  await expect(page.locator("[data-board]")).toBeVisible();
  expect(flight(await glide("Chat"))).toHaveLength(0);
  await expect(page.locator("[data-board]")).toHaveCount(0);
});

test("needs you is yellow everywhere, with readable counts, and red only for failures", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const line = page.locator("[data-bot-header] [data-bot-needs-you]");
  await expect(line).toHaveText("1 needs you", { timeout: 20000 });
  // The header's line: normal text after a yellow dot.
  await expect(line).toHaveClass(/text-foreground/);
  await expect(line.locator("> span")).toHaveClass(/bg-warning/);
  // The Supervisor's sidebar row is selected, so it shows no dot; the header has it.
  const row = page.getByRole("button", { name: "Supervisor", exact: true });
  await expect(row.locator("[data-row-state]")).toHaveCount(0);
  // The Kanban's Needs you column's count: yellow, with dark text that reads in both themes.
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  const badges = [page.locator("[data-board-needs-count]")];
  const contrast = (badge: (typeof badges)[number]) =>
    badge.evaluate((element) => {
      const rgb = (color: string) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d");
        if (!context) return [0, 0, 0];
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const luminance = (color: string) => {
        const [r = 0, g = 0, b = 0] = rgb(color).map((value) => {
          const c = value / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const style = getComputedStyle(element);
      const [a, b] = [luminance(style.color), luminance(style.backgroundColor)].sort(
        (x, y) => y - x,
      );
      return ((a ?? 0) + 0.05) / ((b ?? 0) + 0.05);
    });
  const root = page.locator("html");
  for (const dark of [false, true]) {
    await root.evaluate((html, dark) => html.classList.toggle("dark", dark), dark);
    for (const badge of badges) {
      await expect(badge).toHaveClass(/bg-warning/);
      await expect(badge).toHaveClass(/text-warning-foreground/);
      expect(await contrast(badge)).toBeGreaterThan(4.5);
    }
  }
  // Nothing that waits on the person is red on the Kanban; only a failure is.
  await expect(page.locator("[data-board] .bg-destructive")).toHaveCount(0);
  const card = page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    .filter({ hasText: "Write" });
  await card.getByRole("button", { name: "Allow once" }).first().click();
  await expect(line).toHaveCount(0);
});

test("every bot row counts what its header does, and the selected row shows none", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  const supervisor = bots.getByRole("button", { name: "Supervisor", exact: true });
  await expect(page.locator("[data-bot-header] [data-bot-needs-you]")).toBeVisible({
    timeout: 20000,
  });
  // Selected: no count and no dot on its row.
  await expect(supervisor.getByLabel(/need you/)).toHaveCount(0);
  await expect(supervisor.locator("[data-row-state]")).toHaveCount(0);
  const number = async (locator: Locator) =>
    (await locator.count()) ? Number((await locator.first().textContent())?.split(" ")[0]) : 0;
  // Each row's own button, not its menu's.
  const names = (await bots
    .locator("[data-bot-row] > button:first-child")
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute("aria-label")).filter(Boolean),
    )) as string[];
  const headers = new Map<string, number>();
  for (const name of names.filter((name) => name !== "New bot")) {
    await bots.getByRole("button", { name, exact: true }).click();
    const line = page.locator(
      name === "Supervisor"
        ? "[data-bot-header] [data-bot-needs-you]"
        : "[data-bot-title] [data-bot-needs-you]",
    );
    await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();
    await page.waitForTimeout(300);
    headers.set(name, await number(line));
    const row = bots.getByRole("button", { name, exact: true });
    await expect(row.getByLabel(/need you/)).toHaveCount(0);
    await expect(row.locator('[data-row-state="attention"], [data-row-state="done"]')).toHaveCount(
      0,
    );
  }
  // From another page, each row shows its header's number, the Supervisor's the whole team's.
  const other = names.find((name) => name !== "Supervisor" && name !== "New bot");
  if (other) await bots.getByRole("button", { name: other, exact: true }).click();
  for (const [name, count] of headers) {
    if (name === other) continue;
    const label = bots.getByRole("button", { name, exact: true }).getByLabel(/need you/);
    expect(await number(label)).toBe(count);
  }
  const total = [...headers].reduce(
    (sum, [name, count]) => sum + (name === "Supervisor" ? 0 : count),
    0,
  );
  expect(headers.get("Supervisor")).toBeGreaterThanOrEqual(total);
  // Answer the Supervisor's own approval again, so later tests start clean.
  await supervisor.click();
  await page.locator("[data-bot-header] [data-bot-needs-you]").click();
  const card = page.getByRole("dialog", { name: "Review Needs you item" });
  const next = card.getByRole("button", { name: "Next item" });
  while (await next.isEnabled()) await next.click();
  await card.getByRole("button", { name: "Allow once" }).click();
});

test("the Chat and Kanban switch shows its focus ring only for the keyboard", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  const views = page.getByRole("tablist", { name: "Supervisor view" });
  const [chat, kanban] = [
    views.getByRole("tab", { name: "Chat" }),
    views.getByRole("tab", { name: "Kanban" }),
  ];
  // Whether it draws the app's ring: keyboard focus only, and never the browser's outline.
  const ringed = (tab: Locator) =>
    tab.evaluate(
      (el) =>
        el.matches(":focus-visible:not([data-pointer-focus])") &&
        getComputedStyle(el).boxShadow.includes("0px 0px 0px 2px"),
    );
  const outline = (tab: Locator) => tab.evaluate((el) => getComputedStyle(el).outlineStyle);
  await kanban.click();
  await expect(kanban).toHaveAttribute("aria-selected", "true");
  expect(await ringed(kanban)).toBe(false);
  expect(await outline(kanban)).toBe("none");
  // Pressed with no pointer event, as an accessibility press does: still no ring.
  await chat.evaluate((el: HTMLElement) => {
    el.focus();
    el.click();
  });
  await expect(chat).toHaveAttribute("aria-selected", "true");
  expect(await ringed(chat)).toBe(false);
  expect(await outline(chat)).toBe("none");
  // From the keyboard, the ring.
  await page.keyboard.press("Tab");
  await expect(kanban).toBeFocused();
  expect(await ringed(kanban)).toBe(true);
  await page.keyboard.press(" ");
  await expect(kanban).toHaveAttribute("aria-selected", "true");
  expect(await ringed(kanban)).toBe(true);
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(chat).toHaveAttribute("aria-selected", "true");
});

test("a failed step in a bot's chat says what happened in plain words, its output behind the chevron", async ({
  page,
}) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-failed-command");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const step = page.locator('article[data-tool-status="failed"]');
  await expect(step).toBeVisible({ timeout: 20000 });
  await expect(step.locator("[data-step-failure]")).toHaveText("Something went wrong");
  // Never the raw output on the row: no error text, no JSON.
  await expect(step).not.toContainText("Error: expected");
  await expect(step).not.toContainText("{");
  // The raw detail stays behind the row's chevron.
  await step.getByRole("button").first().click();
  await expect(step).toContainText("Error: expected 'Ran a command' to be 'Ran pnpm test'");
  await expect(step.locator("[data-step-failure]")).toHaveCount(0);
});

test("an empty reply shows neither in the chat nor in a bot's sidebar row", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-empty-reply");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  // The empty reply itself is not shown in the chat, nor its copy button.
  const row0 = page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: "Supervisor", exact: true });
  await expect(row0.locator("[data-bot-detail]")).toHaveText("primitive-empty-reply", {
    timeout: 20000,
  });
  await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
    timeout: 20000,
  });
  await expect(start.getByRole("log")).not.toContainText(/no response requested/i);
  // Its row previews the message before the empty reply.
  const row = page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: "Supervisor", exact: true });
  await expect(row.locator("[data-bot-detail]")).toHaveText("primitive-empty-reply");
  await expect(page.getByRole("navigation", { name: "Primary" })).not.toContainText(
    /no response requested/i,
  );
});

test("the chat timeline fades out above the composer and ends with its last message whole", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const box = start.getByRole("textbox", { name: "Message Codex", exact: true });
  for (const text of [
    "First",
    "Second",
    "Third",
    "Fourth",
    "Fifth",
    "Sixth",
    "Seventh",
    "Eighth",
  ].map((word) => `${word} note`)) {
    await box.fill(text);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(start.getByRole("log").getByText(text, { exact: true })).toBeVisible({
      timeout: 20000,
    });
    await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
      timeout: 20000,
    });
  }
  const log = start.getByRole("log", { name: "Chat timeline" });
  const fade = start.locator("[data-chat-bottom-fade]");
  // The page's colour over the timeline's last 24px, down to where the timeline ends.
  await expect(fade).toHaveCSS("background-image", /linear-gradient/);
  const [fadeBox, logBox] = [await fade.boundingBox(), await log.boundingBox()];
  expect(fadeBox && Math.abs(fadeBox.height - 24)).toBeLessThan(1);
  expect(
    fadeBox && logBox && Math.abs(fadeBox.y + fadeBox.height - (logBox.y + logBox.height)),
  ).toBeLessThan(1);
  // At the end, the last message sits whole above the fade.
  await expect(start.locator("[data-chat-latest]")).toHaveCount(0);
  const last = log.locator("[data-message-id]").last();
  await expect
    .poll(async () => {
      const [lastBox, edge] = [await last.boundingBox(), await fade.boundingBox()];
      return lastBox && edge ? lastBox.y + lastBox.height - edge.y : 999;
    })
    .toBeLessThanOrEqual(0.5);
  // Scrolled up, Latest floats over the fade and takes no room from the timeline.
  await log.hover();
  await page.mouse.wheel(0, -600);
  const latest = start.locator("[data-chat-latest]");
  await expect(latest.getByRole("button", { name: "Latest" })).toBeVisible();
  const [latestBox, after, edge] = [
    await latest.getByRole("button").boundingBox(),
    await log.boundingBox(),
    await fade.boundingBox(),
  ];
  expect(after && logBox && Math.abs(after.height - logBox.height)).toBeLessThan(1);
  expect(latestBox && edge && latestBox.y + latestBox.height > edge.y).toBe(true);
  // Text behind it is blurred, as behind the Supervisor's name card.
  await expect(latest.getByRole("button", { name: "Latest" })).toHaveCSS(
    "backdrop-filter",
    /blur\(/,
  );
  expect(latestBox && after && latestBox.y + latestBox.height <= after.y + after.height + 0.5).toBe(
    true,
  );
});

test("a dismissed question reads as dismissed, not as a failure", async ({ page }) => {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("primitive-dismissed-question");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  const row = start
    .getByRole("log")
    .getByRole("article", { name: "Tool call" })
    .filter({ hasText: "Which heading style?" })
    .last();
  await expect(row).toBeVisible({ timeout: 20000 });
  await expect(row.getByText("Dismissed", { exact: true })).toHaveClass(/text-muted-foreground/);
  await expect(row.locator(".text-destructive")).toHaveCount(0);
  await expect(row).not.toContainText("Failed");
  await expect(row.locator("[data-step-failure]")).toHaveCount(0);
});

/** Makes a bot from the sidebar's "+"; its page opens. */
async function newBot(page: Page, name: string, role = "") {
  // The dialog sets no role; an existing bot's role is saved from the daemon.
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New bot" });
  await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  if (role) await setBotRole("ws://127.0.0.1:7429/ws", name, role);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("a bot's row opens its menu on right-click or from its ⋯, and the Supervisor's only edits", async ({
  page,
}) => {
  test.setTimeout(60000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await expect(page.getByTestId("supervisor-page")).toBeVisible();
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  // The daemon is shared and holds 16 bots at most: an earlier spec's bot does, or a new one.
  await expect(bots.locator('[data-bot-row="supervisor"]')).toBeVisible();
  const first = bots
    .locator("[data-bot-row]:not([data-bot-row='supervisor']) > button:first-child")
    .first();
  if (!(await first.count())) await newBot(page, `Menu ${String(Date.now()).slice(-5)}`);
  const name = (await first.getAttribute("aria-label")) ?? "";
  // By its ID: while a menu is open, the rest of the page is hidden from role queries.
  const id = await bots.getByRole("button", { name, exact: true }).getAttribute("data-bot-id");
  const row = page.locator(`[data-bot-row="${id}"]`);
  const more = row.getByRole("button", { name: `Actions for ${name}`, exact: true });
  // Another page, so the row is not the selected one and shows its hover state only.
  await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  await page.mouse.move(0, 0);
  // The ⋯ shows on hover and keyboard focus only, at the row's right edge.
  await expect(more).toHaveCSS("opacity", "0");
  await row.hover();
  await expect(more).toHaveCSS("opacity", "1");
  const [rowBox, moreBox] = [await row.boundingBox(), await more.boundingBox()];
  expect(rowBox && moreBox && rowBox.x + rowBox.width - (moreBox.x + moreBox.width)).toBeLessThan(
    2,
  );
  await page.mouse.move(0, 0);
  await expect(more).toHaveCSS("opacity", "0");
  await row.getByRole("button", { name, exact: true }).focus();
  await expect(more).toHaveCSS("opacity", "1");

  // Right-click: Edit, a separator, then Delete in the destructive style. The row keeps its hover
  // state while the menu is open.
  const rest = await row.evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.mouse.move(0, 0);
  await row.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["Edit", "Delete"]);
  await expect(menu.getByRole("separator")).toHaveCount(1);
  await expect(menu.getByRole("menuitem", { name: "Delete" })).toHaveAttribute(
    "data-variant",
    "destructive",
  );
  await page.mouse.move(0, 0);
  await expect
    .poll(() => row.evaluate((element) => getComputedStyle(element).backgroundColor))
    .not.toBe(rest);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // The ⋯ opens the same menu; Edit opens the bot's settings.
  await row.hover();
  await more.click();
  await expect(menu.getByRole("menuitem")).toHaveText(["Edit", "Delete"]);
  await menu.getByRole("menuitem", { name: "Edit" }).click();
  const settings = page.getByRole("dialog", { name });
  await expect(settings.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(name);
  await expect(settings.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);

  // The original Supervisor's row: its menu only edits its look, as it cannot be deleted or
  // renamed; Edit opens its settings, titled "Supervisor", with no Name field.
  const supervisor = page.locator('[data-bot-row="supervisor"]');
  await supervisor.click({ button: "right" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Edit"]);
  await expect(menu.getByRole("separator")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await supervisor.hover();
  await supervisor.getByRole("button", { name: "Actions for Supervisor", exact: true }).click();
  await menu.getByRole("menuitem", { name: "Edit" }).click();
  const own = page.getByRole("dialog", { name: "Supervisor" });
  await expect(own).toBeVisible();
  await expect(own.getByRole("textbox", { name: "Name" })).toHaveCount(0);
  await expect(own.getByRole("group", { name: "Name picks" })).toHaveCount(0);
  await expect(own.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(own).toHaveCount(0);
});

test("Delete asks first, then takes the bot, what waits in it and its page away", async ({
  page,
}) => {
  test.setTimeout(90000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  const name = `Gone ${String(Date.now()).slice(-5)}`;
  await newBot(page, name);
  await chooseProvider(start);
  // Its own approval waits, and counts on the Supervisor's row with the team's.
  await start
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Please approve the haiku write");
  await start.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(page.locator("[data-bot-title] [data-bot-needs-you]")).toHaveText("1 needs you", {
    timeout: 20000,
  });
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  const number = async (locator: Locator) =>
    (await locator.count()) ? Number((await locator.first().textContent())?.split(" ")[0]) : 0;
  const supervisorCount = bots
    .getByRole("button", { name: "Supervisor", exact: true })
    .getByLabel(/need you/);
  await expect.poll(() => number(supervisorCount)).toBeGreaterThan(0);
  const before = await number(supervisorCount);
  const id = await bots.getByRole("button", { name, exact: true }).getAttribute("data-bot-id");
  const row = page.locator(`[data-bot-row="${id}"]`);
  const confirm = page.getByRole("dialog", { name: `Delete “${name}”?` });

  // Cancel and Escape close the confirm and keep the bot.
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(confirm).toContainText("Its chats stay in your workspaces and move to Supervisor.");
  await expect(confirm.getByRole("button", { name: "Cancel", exact: true })).toHaveAttribute(
    "data-variant",
    "outline",
  );
  await expect(confirm.getByRole("button", { name: "Delete", exact: true })).toHaveAttribute(
    "data-variant",
    "destructive",
  );
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await row.hover();
  await row.getByRole("button", { name: `Actions for ${name}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(confirm).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  await expect(row).toHaveCount(1);

  // Delete: the row goes, its page gives way to the Supervisor's, and its item leaves the count.
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Supervisor" })).toBeAttached();
  await expect
    .poll(async () => number(page.locator("[data-bot-header] [data-bot-needs-you]")))
    .toBe(before - 1);
});

/** Sends a message in the open chat and waits for its turn to end or stop on a request. */
async function sendIn(page: Page, text: string) {
  const start = page.getByTestId("supervisor-page");
  await start.getByRole("textbox", { name: "Message Codex", exact: true }).fill(text);
  await start.getByRole("button", { name: "Send message", exact: true }).click();
}

/** Deletes a bot from its row's menu, so the shared daemon stays under its 16 bots. */
async function deleteBot(page: Page, name: string) {
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  const id = await bots.getByRole("button", { name, exact: true }).getAttribute("data-bot-id");
  await page.locator(`[data-bot-row="${id}"]`).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page
    .getByRole("dialog", { name: `Delete “${name}”?` })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(page.locator(`[data-bot-row="${id}"]`)).toHaveCount(0);
}

test("a bot's requests, results and failures show in the Supervisor's chat with its actions", async ({
  page,
}) => {
  test.setTimeout(120000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const name = `Rows ${String(Date.now()).slice(-5)}`;
  await newBot(page, name);
  await chooseProvider(start);
  const send = start.getByRole("button", { name: "Send message", exact: true });
  await sendIn(page, "Hello there");
  await expect(send).toBeVisible({ timeout: 20000 });
  await sendIn(page, "Please approve the haiku write");
  await expect(page.locator("[data-bot-title] [data-bot-needs-you]")).toHaveText("1 needs you", {
    timeout: 20000,
  });
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  const log = start.getByRole("log", { name: "Chat timeline" });

  // Its finished turn: the bot's avatar and name in place of the workspace, its reply quoted.
  const finished = log.getByRole("article", { name: `${name} finished`, exact: true });
  await expect(finished).toBeVisible({ timeout: 20000 });
  await expect(finished.locator("[data-row-bot]")).toHaveCount(1);
  // The bot's own character, still, at 16px, centred on the line in the box a workspace's image
  // has (so the row keeps its height), its name beside it on the same baseline.
  const rowMark = finished.locator("[data-row-bot]");
  await expect(rowMark.locator("[data-bot-character]")).toHaveCSS("width", "16px");
  await expect(rowMark.locator("[data-bot-character] .supervisor-character")).toHaveAttribute(
    "data-material-status",
    "ready",
  );
  const [markBox, rowCharacterBox, titleLine] = [
    await rowMark.boundingBox(),
    await rowMark.locator("[data-bot-character]").boundingBox(),
    await rowMark.locator("..").boundingBox(),
  ];
  expect(markBox?.width).toBeCloseTo(11.375, 1);
  expect(
    Math.abs(
      (rowCharacterBox?.y ?? 0) +
        (rowCharacterBox?.height ?? 0) / 2 -
        ((markBox?.y ?? 0) + (markBox?.height ?? 0) / 2),
    ),
  ).toBeLessThanOrEqual(0.5);
  // The title line is no taller than its text's line.
  expect(titleLine?.height ?? 99).toBeLessThanOrEqual(21);
  await expect(finished.locator("[data-finished-quote]")).toContainText("Hello from Codex");
  await expect(finished.getByRole("button", { name: "Copy quote" })).toBeAttached();

  // Its approval: Allow once and Decline from the left, Ask <bot> at the right edge.
  const approval = log.getByRole("article", { name: `${name} needs your approval`, exact: true });
  await expect(approval).toBeVisible();
  await expect(approval.locator("[data-row-bot]")).toHaveCount(1);
  const allow = approval.getByRole("button", { name: "Allow once", exact: true });
  await expect(allow).toBeVisible();
  await expect(approval.getByRole("button", { name: "Decline", exact: true })).toBeVisible();
  const ask = approval.getByRole("button", { name: `Ask ${name}`, exact: true });
  const [allowBox, askBox] = [await allow.boundingBox(), await ask.boundingBox()];
  expect(allowBox && askBox && askBox.x > allowBox.x + allowBox.width).toBe(true);
  // The rows add nothing to what needs you: the header counts the request once.
  const header = page.locator("[data-bot-header] [data-bot-needs-you]");
  const shown = async () =>
    (await header.count()) ? Number((await header.textContent())?.split(" ")[0]) : 0;
  const count = await shown();
  // The row opens the Needs you dialog on its item.
  await approval.getByRole("button", { name: `Review ${name} needs your approval` }).click();
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(`of ${count}`);
  await expect(dialog).toContainText("haiku.txt");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await allow.click();
  await expect(approval).toHaveCount(0);
  await expect.poll(shown).toBe(count - 1);

  // Its question: Answer opens the review, which answers it.
  await bots.getByRole("button", { name, exact: true }).click();
  await sendIn(page, "Please ask me a question");
  await expect(page.locator("[data-bot-title] [data-bot-needs-you]")).toHaveText("1 needs you", {
    timeout: 20000,
  });
  await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  const question = log.getByRole("article", { name: `${name} needs your answer`, exact: true });
  await expect(question).toBeVisible({ timeout: 20000 });
  await expect(question.getByRole("button", { name: `Ask ${name}`, exact: true })).toBeVisible();
  await question.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(dialog.getByRole("heading")).toHaveText("Which color?");
  await dialog.getByRole("radio").first().click();
  await dialog.getByRole("button", { name: "Submit answer" }).click();
  if (await dialog.count()) await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);

  // Its failure, while the person is elsewhere (a failure seen as it happens needs nothing):
  // Try again from the left, Ask <bot> at the right; asking opens the bot's page.
  const message = start.getByRole("textbox", { name: "Message Codex", exact: true });
  await message.fill(`@${name.slice(0, 6)}`);
  await page.getByRole("listbox", { name: "Mention" }).getByRole("option", { name }).click();
  await message.pressSequentially("Please fail now");
  await send.click();
  const failed = log
    .getByRole("article", { name: `${name} failed`, exact: true })
    .filter({ has: page.locator("[data-row-bot]") });
  await expect(failed).toBeVisible({ timeout: 20000 });
  await expect(failed.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  await failed.getByRole("button", { name: `Ask ${name}`, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();
  await deleteBot(page, name);
});

test("a hand-off shows as one row in the Supervisor's chat that updates in place", async ({
  page,
}) => {
  test.setTimeout(120000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const name = `Hand ${String(Date.now()).slice(-5)}`;
  await newBot(page, name);
  await chooseProvider(start);
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  const log = start.getByRole("log", { name: "Chat timeline" });
  const message = start.getByRole("textbox", { name: "Message Codex", exact: true });
  const handOff = async (text: string) => {
    await message.fill(`@${name.slice(0, 6)}`);
    await page.getByRole("listbox", { name: "Mention" }).getByRole("option", { name }).click();
    await message.pressSequentially(text);
    await start.getByRole("button", { name: "Send message", exact: true }).click();
  };
  // While it runs: both avatars, "Supervisor › <bot>", In progress and the request.
  await handOff("Please hold this");
  const rowOf = (word: string) =>
    log.getByRole("article", { name: `${name} ${word}`, exact: true });
  const running = rowOf("in progress");
  await expect(running).toBeVisible({ timeout: 20000 });
  await expect(running.locator("[data-row-bot]")).toHaveCount(2);
  await expect(running).toContainText(`Supervisor ›`);
  await expect(running.locator("[data-finished-quote]")).toContainText("Please hold this");
  const rows = () => log.getByRole("article", { name: new RegExp(`^${name} `) }).count();
  const before = await rows();
  // Stopped from the bot's page: the same row now says Failed, and no second row is added.
  await bots.getByRole("button", { name, exact: true }).click();
  await start.getByRole("button", { name: "Interrupt agent", exact: true }).click();
  await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
    timeout: 20000,
  });
  await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  await expect(rowOf("failed")).toBeVisible({ timeout: 20000 });
  await expect(running).toHaveCount(0);
  expect(await rows()).toBe(before);
  // A quick one ends Finished, with the bot's reply quoted.
  await handOff("Say hello");
  const finished = rowOf("finished");
  await expect(finished).toBeVisible({ timeout: 20000 });
  await expect(finished.locator("[data-finished-quote]")).toContainText("Hello from Codex");
  await expect(finished.getByRole("button", { name: "Copy quote" })).toBeAttached();
  await deleteBot(page, name);
});

test("an answered request shrinks to one line saying how, wherever it was answered", async ({
  page,
}) => {
  test.setTimeout(150000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const name = `Done ${String(Date.now()).slice(-5)}`;
  await newBot(page, name);
  await chooseProvider(start);
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  const log = start.getByRole("log", { name: "Chat timeline" });
  const approval = log.getByRole("article", { name: `${name} needs your approval`, exact: true });
  const lines = log.locator("article[data-answered]").filter({ hasText: name });
  // The bot asks again; the person goes to the Supervisor's chat, where its row waits.
  const ask = async () => {
    await bots.getByRole("button", { name, exact: true }).click();
    await sendIn(page, "Please approve the haiku write");
    await expect(start.locator("[data-pending-input]")).toBeVisible({ timeout: 20000 });
  };
  const back = async () => {
    await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
    await expect(page.getByRole("tab", { name: /^Chat/ })).toBeVisible();
  };
  const shrunk = async (count: number, word: string) => {
    // A bot's run of done rows folds (see the next spec): open the folds to read every line.
    await expect(approval).toHaveCount(0, { timeout: 20000 });
    await expect(async () => {
      for (const toggle of await log
        .getByRole("article", { name: "Earlier results" })
        .getByRole("button", { expanded: false })
        .all())
        await toggle.click();
      await expect(lines).toHaveCount(count, { timeout: 1000 });
    }).toPass({ timeout: 20000 });
    const line = lines.last();
    await expect(line).toHaveAttribute("data-answered", word);
    // One muted line: the bot, what it asked, and how it was answered.
    await expect(line.locator("[data-row-bot]")).toHaveCount(1);
    await expect(line).toContainText("haiku.txt");
    await expect(line).toContainText(word);
    await expect(approval).toHaveCount(0);
  };

  // From the row itself.
  await ask();
  await back();
  await approval.getByRole("button", { name: "Allow once", exact: true }).click();
  await shrunk(1, "Allowed once");
  // From the Needs you dialog.
  await ask();
  await back();
  await approval.getByRole("button", { name: `Review ${name} needs your approval` }).click();
  const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
  await dialog.getByRole("button", { name: "Decline", exact: true }).click();
  if (await dialog.count()) await page.keyboard.press("Escape");
  await shrunk(2, "Declined");
  // From the Kanban.
  await ask();
  await back();
  await page.getByRole("tab", { name: /^Kanban/ }).click();
  await page
    .locator('[data-board-column="Needs you"] [data-board-card]')
    .filter({ hasText: name })
    .getByRole("button", { name: "Allow once" })
    .click();
  await page.getByRole("tab", { name: /^Chat/ }).click();
  await shrunk(3, "Allowed once");
  // From the bot's own chat, while the Supervisor's is off screen.
  await ask();
  await start
    .locator("[data-pending-input]")
    .getByRole("button", { name: "Allow once", exact: true })
    .click();
  await expect(start.locator("[data-pending-input]")).toHaveCount(0);
  await back();
  await shrunk(4, "Allowed once");
  await deleteBot(page, name);
});

test("a bot's run of finished or answered rows folds, and a waiting request never does", async ({
  page,
}) => {
  test.setTimeout(120000);
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const start = page.getByTestId("supervisor-page");
  await expect(start).toBeVisible();
  await chooseProvider(start);
  const name = `Fold ${String(Date.now()).slice(-5)}`;
  await newBot(page, name);
  await chooseProvider(start);
  const send = start.getByRole("button", { name: "Send message", exact: true });
  for (const text of ["First note", "Second note", "Third note"]) {
    await sendIn(page, text);
    await expect(start.getByRole("log").getByText(text, { exact: true })).toBeVisible();
    await expect(send).toBeVisible({ timeout: 20000 });
  }
  await sendIn(page, "Please approve the haiku write");
  await expect(start.locator("[data-pending-input]")).toBeVisible({ timeout: 20000 });
  const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
    name: "Bots",
  });
  await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  const log = start.getByRole("log", { name: "Chat timeline" });
  // Three Finished rows from the bot: the latest stays, the two before it fold into one line.
  const fold = log.getByRole("article", { name: "Earlier results" }).last();
  await expect(fold).toBeVisible({ timeout: 20000 });
  await expect(fold).toContainText("2 earlier results");
  await expect(log.getByRole("article", { name: `${name} finished`, exact: true })).toHaveCount(1);
  // The request still waiting stays out of the fold, with its actions.
  const approval = log.getByRole("article", { name: `${name} needs your approval`, exact: true });
  await expect(approval).toBeVisible();
  await expect(approval.getByRole("button", { name: "Allow once", exact: true })).toBeVisible();
  // The fold opens as today's does.
  await fold.getByRole("button", { name: "2 earlier results" }).click();
  await expect(fold.getByRole("article", { name: `${name} finished`, exact: true })).toHaveCount(2);
  // Once answered, it joins the run: four rows, three folded under the latest. The turn it let
  // carry on ends without a reply, so it adds no Finished row.
  await approval.getByRole("button", { name: "Allow once", exact: true }).click();
  await expect(log.getByRole("article", { name: "Earlier results" }).last()).toContainText(
    "3 earlier results",
    { timeout: 20000 },
  );
  await deleteBot(page, name);
});

test("a bot asked for workspace work starts a named chat there, and its approvals come from it", async ({
  page,
}) => {
  test.setTimeout(120000);
  const cleanup = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", { delegate: false });
  const name = `Maker ${String(Date.now()).slice(-5)}`;
  const chat = `Write haiku ${String(Date.now()).slice(-4)}`;
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    await newBot(page, name, "Engineer");
    await chooseProvider(start);
    // As its instructions say, the bot starts a chat named after the task in the workspace and
    // passes the request on; the work, and its approval, happen in that chat.
    await sendIn(
      page,
      `Start a workspace chat named ${chat} in Star Catcher for: Please approve the haiku write`,
    );
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const row = sidebar.locator("[data-agent-id]", { hasText: chat });
    await expect(row).toBeVisible({ timeout: 20000 });
    await expect(row.locator(`[data-chat-owner="${name}"]`)).toHaveCount(1);
    // Under its workspace: the nearest workspace row above it is Star Catcher's.
    const workspace = await row.evaluate((element) => {
      const rows = [...document.querySelectorAll("[data-workspace-row]")];
      const above = rows.filter(
        (r) => r.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return above.at(-1)?.querySelector("[data-workspace-id]")?.getAttribute("aria-label");
    });
    expect(workspace).toMatch(/^Star Catcher/);
    // Its approval reaches the bot's header, and the Supervisor's chat as that chat's session
    // row: the bot's character and name, then the workspace and the chat.
    await expect(page.locator("[data-bot-title] [data-bot-needs-you]")).toHaveText("1 needs you", {
      timeout: 20000,
    });
    const bots = sidebar.getByRole("region", { name: "Bots" });
    await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
    const log = start.getByRole("log", { name: "Chat timeline" });
    const approval = log.locator("div[data-session-row]", { hasText: chat });
    await expect(approval).toHaveCount(1, { timeout: 20000 });
    await expect(approval).toHaveAttribute("data-session-row", "approval");
    await expect(approval.locator("[data-session-owner]")).toHaveText(name);
    await expect(approval).toContainText("Star Catcher");
    await expect(approval).toContainText("haiku.txt");
    // The bot's own turn only started that chat: no Finished row of its own.
    const finished = log.getByRole("article", { name: `${name} finished`, exact: true });
    await expect(finished).toHaveCount(0);
    // The row opens the Needs you review, titled with the file.
    await approval.locator("[data-session-open]").click({ position: { x: 4, y: 4 } });
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    const title = (await dialog.getByRole("heading").first().textContent())?.trim() ?? "";
    expect(title).toMatch(/haiku\.txt/);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    // Declined, the same row updates in place: no longer waiting.
    await approval.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(approval).not.toHaveAttribute("data-session-row", "approval", { timeout: 20000 });
    await expect(log.locator("div[data-session-row]", { hasText: chat })).toHaveCount(1);

    // A turn with nothing to say posts no Finished row either; one with a reply still does.
    await bots.getByRole("button", { name, exact: true }).click();
    await sendIn(page, "primitive-empty-reply");
    await expect(start.getByRole("button", { name: "Send message", exact: true })).toBeVisible({
      timeout: 20000,
    });
    await sendIn(page, "Hello there");
    await expect(start.getByRole("log")).toContainText("Hello from Codex", { timeout: 20000 });
    await bots.getByRole("button", { name: "Supervisor", exact: true }).click();
    await expect(finished).toHaveCount(1, { timeout: 20000 });
    await expect(finished.locator("[data-finished-quote]")).toContainText("Hello from Codex");
    await deleteBot(page, name);
  } finally {
    await cleanup();
  }
});

test("a failed bot shows a red dot and count in the sidebar and Failed in its header, until seen", async ({
  page,
}) => {
  test.setTimeout(120000);
  const url = "ws://127.0.0.1:7429/ws";
  const failing = await seedSupervisorWorkspaces(url, {
    delegate: false,
    bot: `Faller ${String(Date.now()).slice(-5)}`,
  });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await expect(page.getByTestId("supervisor-page")).toBeVisible();
    // A chat the bot owns fails while the person is elsewhere (failures from before the app
    // opened count as seen).
    await sendToChat(url, failing.notes, "Please fail this check", "failed");
    const row = page.locator(`[data-bot-row="${failing.botId}"]`);
    // Its chat's failure is all that waits: a red dot and its count, where the yellow ones go.
    const count = row.locator("[data-bot-count]");
    await expect(count).toHaveAttribute("data-bot-count", "failed", { timeout: 20000 });
    await expect(count).toHaveText("1");
    await expect(count).toHaveAccessibleName("1 failed");
    const dot = row.locator('[data-row-state="failed"] > span');
    await expect(dot).toHaveClass(/bg-destructive/);
    await expect(dot).toHaveCSS("width", "5px");
    // The count is styled as the yellow one is: the same size, colour and place.
    await expect(count).toHaveCSS("font-size", "12px");
    await expect(count).toHaveClass("text-xs tabular-nums");

    // Its page's header: a red dot and "Failed" after the name, as "N needs you" is drawn.
    await row.getByRole("button", { name: failing.botName, exact: true }).click();
    const line = page.locator("[data-bot-title] [data-bot-needs-you]");
    await expect(line).toHaveText("Failed");
    await expect(line).toHaveAttribute("data-bot-failed", "");
    await expect(line.locator("span").first()).toHaveClass(/bg-destructive/);
    await expect(line).toHaveCSS("font-size", "12px");
    // The original Supervisor's row still counts the whole team, failures as needing you.
    const team = page.locator('[data-bot-row="supervisor"] [data-bot-count]');
    await expect(team).toHaveAttribute("data-bot-count", "needs-you");
    await expect(team).toHaveAccessibleName(/^\d+ need you$/);
    // Beside it, the dot bot rows have, in their place: red, as failures are all that waits.
    const teamDot = page.locator('[data-bot-row="supervisor"] [data-row-state="failed"] > span');
    await expect(teamDot).toHaveClass(/bg-destructive/);
    await expect(teamDot).toHaveCSS("width", "5px");
    const [teamDotBox, teamBox, teamName] = [
      await teamDot.boundingBox(),
      await team.boundingBox(),
      await page.locator('[data-bot-row="supervisor"] [data-bot-row-name]').boundingBox(),
    ];
    expect(teamDotBox && teamBox && teamBox.x - (teamDotBox.x + teamDotBox.width)).toBeLessThan(16);
    const middle = (box: { y: number; height: number } | null) =>
      box ? box.y + box.height / 2 : 0;
    expect(Math.abs(middle(teamDotBox) - middle(teamName))).toBeLessThanOrEqual(1);

    // Once the failed chat has been seen, it waits on nobody: both go.
    await page
      .getByRole("navigation", { name: "Primary" })
      .locator(`[data-agent-id="${failing.notes}"]`)
      .click();
    await expect(row.locator("[data-bot-count]")).toHaveCount(0, { timeout: 20000 });
    await expect(row.locator('[data-row-state="failed"]')).toHaveCount(0);
    await row.getByRole("button", { name: failing.botName, exact: true }).click();
    await expect(line).toHaveCount(0);
  } finally {
    await failing();
    await removeBot(url, failing.botId);
  }

  // A bot that both needs you and has failed shows the yellow one.
  const both = await seedSupervisorWorkspaces(url, {
    delegate: false,
    bot: `Both ${String(Date.now()).slice(-5)}`,
  });
  try {
    await page.getByRole("button", { name: "Supervisor", exact: true }).click();
    await sendToChat(url, both.tests, "Please approve the test command", "needs_input");
    await sendToChat(url, both.notes, "Please fail this check", "failed");
    const row = page.locator(`[data-bot-row="${both.botId}"]`);
    const count = row.locator("[data-bot-count]");
    await expect(count).toHaveAttribute("data-bot-count", "needs-you", { timeout: 20000 });
    await expect(count).toHaveText("2");
    await expect(row.locator(".bg-destructive")).toHaveCount(0);
    await row.getByRole("button", { name: both.botName, exact: true }).click();
    const line = page.locator("[data-bot-title] [data-bot-needs-you]");
    await expect(line).toHaveText("2 need you");
    await expect(line).not.toHaveAttribute("data-bot-failed");
    await expect(line.locator(".bg-destructive")).toHaveCount(0);
  } finally {
    await both();
    await removeBot(url, both.botId);
  }
});
