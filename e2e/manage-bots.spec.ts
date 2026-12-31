import type { Locator } from "@playwright/test";
import { createLocalBot } from "./support/bot-dock.ts";
import { manageBots, manageRow, openStudio } from "./support/manage-bots.ts";
import { expect, test } from "./signed-in.ts";

/** Its opening is over: a press or key sent within it can come before the dialog listens for one. */
const opened = async (dialog: Locator) => {
  await expect(dialog).toBeVisible();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((move) => move.finished)));
};

const boxOf = async (of: Locator) => {
  const box = await of.boundingBox();
  if (!box) throw new Error("Not on screen");
  return box;
};

/** What General says of a bot: each value under its label. */
const fields = (dialog: Locator) =>
  dialog.getByRole("region", { name: "Profile" }).locator('[data-slot="field"]');

/** What it runs on, in the block under that: each value beside its label. */
const runsOn = (dialog: Locator) =>
  dialog.locator("[data-page-section] ~ [data-settings-card]").first().locator("> *");

const studio = {
  bots: [{ name: "scout" }, { name: "triage", theirs: true }],
  privately: ["notes"],
  personal: ["diary"],
};

test("Manage bots opens over the page and leaves it as it was", async ({ page }) => {
  await manageBots(page, studio);
  await page.goto("/");
  await openStudio(page);
  const channel = page.getByRole("button", { name: "general", exact: true });
  await channel.click();
  const draft = page.getByPlaceholder("Message #general");
  await draft.fill("Half a thought");
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const closings = [
    () => page.keyboard.press("Escape"),
    () => dialog.getByRole("button", { name: "Close", exact: true }).click(),
    () => page.mouse.click(5, 400),
  ];
  for (const close of closings) {
    await manageRow(page).click();
    await opened(dialog);
    await expect(page.locator('[data-slot="sidebar-item"][aria-current="page"]')).toHaveText(
      "general",
    );
    await close();
    await expect(dialog).toHaveCount(0);
    await expect(draft).toHaveValue("Half a thought");
  }
});

test("the list picks whose settings are shown, by pointer, arrows and search", async ({ page }) => {
  await manageBots(page, studio);
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const rows = dialog.getByRole("option");
  const settings = dialog.getByRole("region", { name: "Bot settings" });
  const shows = async (name: string) => {
    await expect(dialog.getByRole("option", { selected: true })).toHaveText(name);
    await expect(settings.getByRole("heading", { name, exact: true })).toBeVisible();
  };
  // The team's bots, then the person's own, which alone has the lock.
  await expect(rows).toHaveText(["scout", "triage", "notes"]);
  await expect(rows.getByTitle(/Only you can use this bot/)).toHaveCount(1);
  await expect(rows.nth(2).getByTitle(/Only you can use this bot/)).toBeVisible();
  await shows("scout");
  // The bot's header is over the tabs, the same on each, and clear of Close.
  await opened(dialog);
  // As tall as the tallest dialog, and in a short window 1rem (13px) from its edges.
  const window = page.viewportSize() ?? { width: 0, height: 0 };
  for (const [height, tall] of [
    [1000, 700],
    [600, 574],
    [window.height, Math.min(700, window.height - 26)],
  ] as const) {
    await page.setViewportSize({ ...window, height });
    await expect.poll(async () => (await boxOf(dialog)).height).toBe(tall);
  }
  await expect(settings.getByText("Bot settings", { exact: true })).toHaveCount(0);
  await expect(settings.getByText("scout", { exact: true })).toHaveCount(1);
  const header = settings.locator("header");
  await expect(header).toHaveText("scout");
  const place = await boxOf(header);
  for (const tab of await settings.getByRole("tab").all()) {
    await tab.click();
    await expect(header.getByRole("button", { name: "Customize character" })).toBeVisible();
    expect(await boxOf(header)).toEqual(place);
    expect((await boxOf(tab)).y).toBeGreaterThanOrEqual(place.y + place.height);
  }
  const heading = await boxOf(settings.getByRole("heading", { name: "scout", exact: true }));
  const close = await boxOf(dialog.getByRole("button", { name: "Close", exact: true }));
  expect(heading.y).toBeGreaterThanOrEqual(close.y + close.height);
  // Centred in the pane, and nothing moves for a bot without the badge.
  const pane = await boxOf(settings);
  expect(Math.abs(heading.x + heading.width / 2 - pane.x - pane.width / 2)).toBeLessThan(1);
  await rows.nth(1).click();
  await expect(header).toHaveText("triage");
  await expect(header.getByRole("button")).toHaveCount(0);
  expect(await boxOf(header)).toEqual(place);

  await shows("triage");
  await page.keyboard.press("ArrowDown");
  await shows("notes");
  await expect(rows.nth(2)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await shows("notes");
  await page.keyboard.press("ArrowUp");
  await shows("triage");

  const search = dialog.getByRole("searchbox", { name: "Search bots" });
  await search.fill("O");
  await expect(rows).toHaveText(["scout", "notes"]);
  await shows("scout");
  await search.press("ArrowDown");
  await shows("notes");
  await expect(search).toBeFocused();
  await search.fill("zzz");
  await expect(dialog.getByText("No matching bots")).toBeVisible();
  await expect(settings).toHaveCount(0);
});

test("a bot's settings are the panel's, for its owner and for a teammate", async ({ page }) => {
  const sent = await manageBots(page, studio);
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await expect(dialog.getByRole("tab")).toHaveText(["General", "Access", "Automations"]);
  await expect(dialog.getByText("Replies use your credits.")).toBeAttached();
  const view = (name: string | RegExp) => dialog.getByRole("region", { name });
  await button("Customize character").click();
  const character = view("Customize character");
  await expect(character).toBeFocused();
  await expect(dialog.getByRole("tab")).toHaveCount(0);
  await character.getByRole("radio", { name: "Violet" }).check({ force: true });
  await button("Save character").click();
  await expect(character).toHaveCount(0);
  await expect(button("Customize character")).toBeFocused();
  expect(sent.splice(0)).toMatchObject([
    { kind: "configure_bot", botId: "scout", appearance: { palette: "violet" } },
  ]);
  // It comes back to the mode and the tab it was opened from.
  await expect(button("Edit")).toBeVisible();
  await dialog.getByRole("tab", { name: "Access" }).click();
  await button("Customize character").click();
  await button("Back").click();
  await expect(dialog.getByRole("tab", { name: "Access" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await dialog.getByRole("tab", { name: "General" }).click();

  await button("Change bot model").click();
  await expect(view("Choose a model").getByRole("searchbox")).toBeVisible();
  // Escape leaves what is open in the pane, one at a time, not Manage bots.
  await page.keyboard.press("Escape");
  await expect(view("Choose a model")).toHaveCount(0);
  await button("Edit").click();
  await dialog.getByLabel("Bot name").fill("scouting");
  // Picking a model comes back to what was typed.
  await button("Change bot model").click();
  await view("Choose a model")
    .getByRole("button", { name: /DeepSeek V4.1 Flash/ })
    .click();
  await expect(view("Choose a model")).toHaveCount(0);
  await expect(dialog.getByLabel("Bot name")).toHaveValue("scouting");
  await button("Save").click();
  await expect(button("Edit")).toBeFocused();
  await expect(dialog.getByRole("option", { selected: true })).toHaveText("scouting");
  expect(sent).toEqual([{ kind: "configure_bot", botId: "scout", name: "scouting" }]);
  await expect(dialog.getByRole("tab", { name: "General" })).toBeVisible();
  await dialog.getByRole("tab", { name: "Automations" }).click();
  await expect(dialog.getByText("Morning briefing")).toBeVisible();
  await button("New automation").click();
  await expect(dialog.getByLabel("Prompt", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await button("Back").click();
  await expect(dialog.getByText("Morning briefing")).toBeVisible();
  await dialog
    .getByRole("tabpanel", { name: "Automations" })
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Morning briefing");

  // Another bot starts on General, with only what a teammate may do.
  await dialog.getByRole("option", { name: "triage" }).click();
  await expect(dialog.getByRole("tab")).toHaveText(["General", "Access"]);
  await expect(dialog.getByRole("tab", { name: "General" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(fields(dialog)).toHaveText([
    "Bot name@triage",
    "RolePlans the week",
    /^ResponsibilitiesRead the board/,
    "OwnerMaya",
  ]);
  await expect(runsOn(dialog)).toHaveText(["ModelDeepSeek V4.1 Flash"]);
  for (const name of ["Edit", "Customize character", "Change bot model"])
    await expect(button(name)).toHaveCount(0);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);

  await dialog.getByRole("option", { name: "scouting" }).click();
  await dialog.getByRole("tab", { name: "Access" }).click();
  await button("Manage access").click();
  await view("Manage access").getByLabel("Maya").check();
  await button("Save").click();
  await expect(view("Manage access")).toHaveCount(0);
  await expect(dialog.getByRole("tab", { name: "Access" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(sent.at(-1)).toEqual({ kind: "share", botId: "scout", people: ["other"] });
  // A channel under Access opens, which leaves Manage bots.
  await dialog.getByRole("button", { name: "general" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByPlaceholder("Message #general")).toBeVisible();
});

test("Devin and Grok Bot show their own settings, and looking starts no chat", async ({ page }) => {
  const sent = await manageBots(page, {
    bots: [
      { name: "product-engineer", provider: "devin" },
      { name: "writer", provider: "grok-bot" },
      { name: "planner", noChat: true },
      { name: "ops", provider: "devin", theirs: true, noChat: true },
    ],
  });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  await expect(dialog.getByRole("heading", { name: "Devin automation" })).toBeVisible();
  await expect(dialog.getByText("Replies not set up")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Disconnect" })).toBeVisible();
  await expect(dialog.locator("header")).toHaveText("product-engineer");
  // Its mark is as large as a character is drawn, and its name is where any other bot's is.
  await opened(dialog);
  const header = dialog.locator("header");
  expect((await boxOf(header.locator("[data-provider-mark]"))).width).toBe(56);
  const places = async () => {
    const [top, avatar, name] = await Promise.all([
      boxOf(header),
      boxOf(header.locator("[data-bot-avatar]")),
      boxOf(header.getByRole("heading")),
    ]);
    return [top, avatar, { y: name.y, height: name.height }];
  };
  const place = await places();
  for (const name of ["writer", "planner"]) {
    await dialog.getByRole("option", { name }).click();
    await expect(header).toHaveText(name);
    expect(await places()).toEqual(place);
  }
  await dialog.getByRole("option", { name: "product-engineer" }).click();
  await expect(dialog.getByRole("button", { name: "Customize character" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await dialog.getByRole("option", { name: "writer" }).click();
  await expect(dialog.getByRole("heading", { name: "Grok Bot routine" })).toBeVisible();
  // Without a chat there is nothing its automations could run in, nor a status to show.
  await dialog.getByRole("option", { name: "planner" }).click();
  await expect(dialog.getByRole("tab")).toHaveText(["General", "Access"]);
  await dialog.getByRole("option", { name: "ops" }).click();
  await expect(dialog.getByText("Shared by Maya.")).toBeVisible();
  await expect(dialog.getByText("Connecting…")).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("New bot goes on to Add a bot, which is what opens with no bots", async ({ page }) => {
  await manageBots(page, { personal: ["diary"] });
  await page.goto("/");
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const add = page.getByRole("dialog", { name: "Add a bot" });
  await expect(dialog.getByRole("option")).toHaveText(["diary"]);
  await expect(dialog.getByTitle(/Only you can use this bot/)).toHaveCount(0);
  await opened(dialog);
  const shell = await dialog.boundingBox();
  const newBot = dialog.getByRole("button", { name: "New bot", exact: true });
  const action = await newBot.boundingBox();
  await newBot.click();
  await expect(dialog).toHaveCount(0);
  await opened(add);
  // The same shell, in the same place, and so is its action.
  await expect.poll(() => add.boundingBox()).toEqual(shell);
  expect(await add.getByRole("button", { name: "Create bot", exact: true }).boundingBox()).toEqual(
    action,
  );
  await page.keyboard.press("Escape");
  await expect(add).toHaveCount(0);

  await openStudio(page);
  await manageRow(page).click();
  await opened(add);
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a bot on this computer is edited, and removed, in the pane", async ({ page }) => {
  test.setTimeout(60_000);
  await manageBots(page);
  await page.goto("/");
  await createLocalBot(page, "Writer");
  await expect(page.getByPlaceholder("Message @writer")).toBeVisible();
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  await expect(runsOn(dialog).last()).toHaveText("MachineThis computer");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await expect(button("Remove bot")).toHaveCount(0);
  await button("Edit").click();
  await dialog.getByLabel("Bot name").fill("editor");
  await button("Save").click();
  await expect(button("Edit")).toBeVisible();
  await expect(button("Remove bot")).toHaveCount(0);
  await expect(dialog.getByRole("heading", { name: "editor", exact: true })).toBeVisible();
  await expect(page.getByPlaceholder("Message @editor")).toBeAttached();
  // Removing asks first, and leaves with the bot.
  await button("Edit").click();
  await button("Remove bot").click();
  await button("Cancel").last().click();
  await button("Remove bot").click();
  await expect(dialog.getByText("Remove @editor from Bots?")).toBeVisible();
  await button("Remove bot").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByPlaceholder("Message @editor")).toHaveCount(0);
});

test("twenty bots scroll above New bot, which stays in view", async ({ page }) => {
  await manageBots(page, {
    bots: Array.from({ length: 20 }, (_, at) => ({ name: "bot-" + (at + 1) })),
  });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  await opened(dialog);
  const newBot = dialog.getByRole("button", { name: "New bot", exact: true });
  const list = dialog.getByRole("listbox", { name: "Bots" });
  const place = await boxOf(newBot);
  const last = dialog.getByRole("option", { name: "bot-20", exact: true });
  await expect(last).not.toBeInViewport();
  // The rows keep their height, however many there are.
  expect((await boxOf(last)).height).toBe(36);
  await list.hover();
  await page.mouse.wheel(0, 2000);
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await newBot.boundingBox()).toEqual(place);
  const box = await boxOf(list);
  expect(box.y + box.height).toBeLessThanOrEqual(place.y);
});

test("a bot's settings fade where there is more to scroll to", async ({ page }) => {
  await manageBots(page, { bots: [{ name: "scout" }, { name: "relay", provider: "devin" }] });
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const settings = dialog.getByRole("region", { name: "Bot settings" });
  await opened(dialog);
  for (const [name, tab] of [
    ["scout", "General"],
    ["scout", "Access"],
    ["scout", "Automations"],
    ["relay", undefined],
  ] as const) {
    await dialog.getByRole("option", { name, exact: true }).click();
    if (tab) await dialog.getByRole("tab", { name: tab }).click();
    const fade = settings.locator("[data-edge-fade]:visible");
    await expect(fade).toHaveAttribute("data-fade-start", "false");
    await expect(fade).toHaveAttribute("data-fade-end", "true");
    await fade.hover();
    await page.mouse.wheel(0, 2000);
    await expect(fade).toHaveAttribute("data-fade-start", "true");
    await expect(fade).toHaveAttribute("data-fade-end", "false");
    // The last line rests clear of the pane's edge.
    const gap = await fade.evaluate((box) => {
      const last = document.createRange();
      last.selectNodeContents(box.firstElementChild ?? box);
      return box.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom;
    });
    expect(Math.abs(gap - 20)).toBeLessThanOrEqual(1);
  }
});

test("going back finds the settings scrolled where they were", async ({ page }) => {
  await manageBots(page, { bots: [{ name: "scout" }, { name: "relay", provider: "devin" }] });
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await opened(dialog);
  const model = button("Change bot model");
  await model.scrollIntoViewIfNeeded();
  const place = await boxOf(model);
  await model.click();
  await expect(model).toBeHidden();
  await button("Back").click();
  expect(await boxOf(model)).toEqual(place);
  // Another bot leaves it too, and it is not open there again on return.
  await model.click();
  await dialog.getByRole("option", { name: "relay" }).click();
  await button("Share with teammates").click();
  await expect(dialog.getByText("Everyone in Studio")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await dialog.getByRole("option", { name: "scout" }).click();
  await expect(button("Edit")).toBeVisible();
  await expect(button("Back")).toHaveCount(0);
});

test("a bot is read first, and edited in the same place", async ({ page }) => {
  const sent = await manageBots(page, {
    bots: [{ name: "scout" }, { name: "planner" }, { name: "blank", blank: true }],
  });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const bot = (name: string) => dialog.getByRole("option", { name, exact: true }).click();
  const name = dialog.getByLabel("Bot name");
  const role = dialog.getByRole("textbox", { name: "Role", exact: true });
  const job = dialog.getByRole("textbox", { name: "Responsibilities" });
  const save = button("Save");
  const labels = fields(dialog).locator('[data-slot="field-label"]');
  const names = ["Bot name", "Role", "Responsibilities"];
  await opened(dialog);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(labels).toHaveText(names);
  const places = () =>
    Promise.all([
      boxOf(dialog.locator("header")),
      boxOf(dialog.getByRole("tab", { name: "General" })),
      boxOf(dialog.getByRole("heading", { name: "Profile" })),
      boxOf(labels.first()),
    ]);
  const before = await places();

  // Its model is a row of its own, open to change in either mode.
  const model = button("Change bot model");
  await expect(model).toHaveText("ModelDeepSeek V4.1 Flash");
  const row = await boxOf(model);
  const block = await boxOf(model.locator(".."));
  expect(row.width).toBe(block.width);
  const profile = await boxOf(dialog.getByRole("region", { name: "Profile" }));
  expect(Math.round(block.y - profile.y - profile.height)).toBe(32);

  // The same fields, in the same place. Typed back to what it was, there is nothing to save.
  await button("Edit").click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("scout");
  await expect(labels).toHaveText(["Bot name", "Role (optional)", "Responsibilities"]);
  expect(await places()).toEqual(before);
  await expect(model).toHaveText("ModelDeepSeek V4.1 Flash");
  expect((await boxOf(model)).height).toBe(row.height);
  await expect(save).toBeDisabled();
  // Disabled, it keeps its pill: Cancel's fill, which shows on the pane in light and in dark.
  const fill = (of: Locator) => of.evaluate((el) => getComputedStyle(el).backgroundColor);
  const settled = () =>
    page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((move) => move instanceof CSSTransition)
          .map((move) => move.finished.catch(() => null)),
      ).then(() => null),
    );
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true, includeHidden: true });
  const filled = async (of: Locator) => {
    await settled();
    expect(await fill(of)).toBe(await fill(cancel));
  };
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    await filled(save);
    await button("Customize character").click();
    await expect(button("Save character")).toBeDisabled();
    await filled(button("Save character"));
    await button("Back").click();
  }
  await role.fill("Plans the month");
  await expect(save).toBeEnabled();
  await role.fill("Plans the week");
  await expect(save).toBeDisabled();

  // Its character opens over it, and both ways back find what was typed. So does another tab.
  await role.fill("Plans the month");
  await button("Customize character").click();
  await expect(role).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(role).toHaveValue("Plans the month");
  await button("Customize character").click();
  await dialog.getByRole("radio", { name: "Violet" }).check({ force: true });
  await button("Save character").click();
  await expect(role).toBeVisible();
  await expect(role).toHaveValue("Plans the month");
  await expect(save).toBeEnabled();
  expect(sent.splice(0)).toMatchObject([{ appearance: { palette: "violet" } }]);
  await dialog.getByRole("tab", { name: "Access" }).click();
  await expect(role).toBeHidden();
  await button("Customize character").click();
  await button("Back").click();
  await expect(role).toBeHidden();
  await dialog.getByRole("tab", { name: "General" }).click();
  await expect(role).toHaveValue("Plans the month");
  await name.fill("not a name");
  await save.click();
  await expect(dialog.getByText(/Start with a letter/)).toBeVisible();

  // Leaving, by either way, or to another bot drops it.
  for (const leave of [
    () => button("Cancel").click(),
    () => page.keyboard.press("Escape"),
    () => bot("planner").then(() => bot("scout")),
  ]) {
    await role.fill("Plans the month");
    await leave();
    await expect(save).toHaveCount(0);
    await expect(button("Customize character")).toBeVisible();
    await button("Edit").click();
    await expect(name).toHaveValue("scout");
    await expect(role).toHaveValue("Plans the week");
    await expect(save).toBeDisabled();
  }
  expect(sent).toEqual([]);

  await role.fill("Plans the month");
  await job.fill("Keep the board tidy.");
  await save.click();
  await expect(fields(dialog)).toHaveText([
    "Bot name@scout",
    "RolePlans the month",
    "ResponsibilitiesKeep the board tidy.",
  ]);
  expect(sent).toEqual([
    {
      kind: "configure_bot",
      botId: "scout",
      role: "Plans the month",
      instructions: "Keep the board tidy.",
    },
  ]);

  // What a bot does not have takes no room until it is edited.
  await bot("blank");
  await expect(labels).toHaveText(["Bot name"]);
  await button("Edit").click();
  await expect(labels).toHaveCount(3);
});

test("every kind of bot's settings are spaced one way", async ({ page }) => {
  await manageBots(page, {
    bots: [
      { name: "scout" },
      { name: "triage", theirs: true },
      { name: "relay", provider: "devin" },
      { name: "idle", idle: true },
    ],
  });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  await opened(dialog);
  const settings = dialog.getByRole("region", { name: "Bot settings" });
  /** Each title row's height, then to its helper line, to its block, and from the block before. */
  const gaps = async () => {
    const sections = settings.locator("[data-page-section]:visible");
    await expect(sections.first()).toBeVisible();
    return sections.evaluateAll((all) =>
      all.map((section, at) => {
        const row = section.querySelector("[data-title-row]");
        const box = row?.getBoundingClientRect();
        const help = row?.nextElementSibling?.getBoundingClientRect();
        const block = section.querySelector("[data-settings-card]")?.getBoundingClientRect();
        const before = all[at - 1]?.getBoundingClientRect();
        const action = row?.querySelector("button")?.getBoundingClientRect();
        return {
          row: box?.height,
          help: help && Math.round(help.top - (box?.bottom ?? 0)),
          block: Math.round((block?.top ?? 0) - ((help ?? box)?.bottom ?? 0)),
          section: before && Math.round(section.getBoundingClientRect().top - before.bottom),
          // Its fill stops 1px short of its box.
          past: action && Math.round(action.right - 1 - (block?.right ?? 0)),
        };
      }),
    );
  };
  /** Where the cost note is from the tab's last block. */
  const note = () =>
    settings.locator("[data-bot-note]:visible").evaluate((line) => {
      const blocks = [...(line.parentElement?.querySelectorAll("[data-settings-card]") ?? [])];
      const [box, block] = [line.getBoundingClientRect(), blocks.at(-1)?.getBoundingClientRect()];
      return {
        left: Math.round(box.left - (block?.left ?? 0)),
        under: Math.round(box.top - (block?.bottom ?? 0)),
        align: getComputedStyle(line).textAlign,
      };
    });
  const section = { row: 28, block: 12, help: undefined, section: undefined, past: undefined };
  const starts = async () =>
    Math.round((await boxOf(settings.locator("[data-title-row]:visible").first())).y);
  const tabs = async () => {
    const boxes = await Promise.all((await settings.getByRole("tab").all()).map(boxOf));
    return boxes.map(({ x, width }) => [Math.round(x), Math.round(width)]);
  };
  expect(await gaps()).toEqual([{ ...section, past: 0 }]);
  expect(await note()).toEqual({ left: 0, under: 12, align: "start" });
  const start = await starts();
  const three = await tabs();
  await dialog.getByRole("button", { name: "Edit", exact: true }).click();
  expect(await gaps()).toEqual([{ ...section, past: expect.any(Number) }]);
  await dialog.getByRole("tab", { name: "Access" }).click();
  expect(await gaps()).toEqual([
    { ...section, help: 4 },
    { ...section, section: 32, past: 0 },
  ]);
  expect(await starts()).toBe(start);
  await dialog.getByRole("tab", { name: "Automations" }).click();
  expect(await gaps()).toEqual([{ ...section, past: 0 }]);
  expect(await starts()).toBe(start);
  expect(await note()).toEqual({ left: 0, under: 12, align: "start" });
  await expect(dialog.getByRole("button", { name: "New automation" })).toHaveAttribute(
    "data-variant",
    "secondary",
  );
  await dialog.getByRole("option", { name: "idle" }).click();
  await dialog.getByRole("tab", { name: "Automations" }).click();
  await expect(settings.getByText("No automations yet")).toBeVisible();
  // Its title row is the filled tab's, with the one button that adds the first.
  expect(await gaps()).toEqual([{ ...section, past: 0 }]);
  expect(await starts()).toBe(start);
  await expect(settings.getByRole("button", { name: "New automation" })).toHaveCount(1);
  expect(await note()).toEqual({ left: 0, under: 12, align: "start" });
  // A bot with two tabs has them where one with three does.
  await dialog.getByRole("option", { name: "triage" }).click();
  expect(await tabs()).toEqual(three.slice(0, 2));
  await dialog.getByRole("option", { name: "relay" }).click();
  await expect(settings.getByRole("heading", { name: "Replies via MCP" })).toBeVisible();
  expect(await gaps()).toEqual([
    { ...section, help: 4, past: 0 },
    { ...section, help: 4, section: 32 },
  ]);
  // New bot is the one primary button.
  const fill = (name: string) =>
    dialog
      .getByRole("button", { name, exact: true })
      .evaluate((button) => getComputedStyle(button).backgroundColor);
  const secondary = await fill("Disconnect");
  expect(await fill("Create reply key")).toBe(secondary);
  expect(await fill("New bot")).not.toBe(secondary);
  // The first section's action is clear of Close.
  const share = await boxOf(settings.getByRole("button", { name: "Share with teammates" }));
  const close = await boxOf(dialog.getByRole("button", { name: "Close", exact: true }));
  expect(share.y).toBeGreaterThanOrEqual(close.y + close.height);
});

test("tab labels stay on one line, without their icons where three do not fit", async ({
  page,
}) => {
  await manageBots(page, { bots: [{ name: "scout" }] });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  await opened(dialog);
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  for (const [width, icons] of [
    [size.width, 3],
    [800, 3],
    [720, 0],
    [600, 0],
    [360, 0],
    [320, 0],
  ] as const) {
    await page.setViewportSize({ ...size, width });
    await expect
      .poll(() =>
        dialog.getByRole("tablist").evaluate((list) => {
          const tabs = [...list.querySelectorAll('[role="tab"]')];
          const labels = tabs.map((tab) => {
            const range = document.createRange();
            range.selectNodeContents(tab);
            return range.getBoundingClientRect();
          });
          const box = list.getBoundingClientRect();
          return {
            icons: tabs.filter((tab) => tab.querySelector("svg")?.getBoundingClientRect().width)
              .length,
            height: Math.max(...tabs.map((tab) => tab.clientHeight)),
            apart: labels.every(
              (label, at) => label.left >= (labels[at - 1]?.right ?? box.left - 4) + 4,
            ),
            inside: (labels.at(-1)?.right ?? Infinity) <= box.right,
          };
        }),
      )
      .toEqual({ icons, height: 44, apart: true, inside: true });
  }
});

test("everything a bot's settings open has one layout", async ({ page }) => {
  await manageBots(page, { bots: [{ name: "scout" }, { name: "relay", provider: "devin" }] });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await opened(dialog);
  let place: object | undefined;
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  const tabs = await boxOf(dialog.getByRole("tablist"));
  const start = await boxOf(dialog.locator("[data-title-row]:visible"));
  const gap = Math.round(start.y - tabs.y - tabs.height);
  /** Its content is as far under Back as a tab's is under the tabs, with its title centred in the pane, its rows in a block, and its button at the same bottom right corner. */
  const check = async (title: string, confirm?: string) => {
    const view = dialog.getByRole("region", { name: title, exact: true });
    await expect(view.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(view.locator("[data-settings-card]").first()).toBeVisible();
    const back = await boxOf(view.getByRole("button", { name: "Back" }));
    expect((place ??= back)).toEqual(back);
    // The title is centred in the pane, level with Back and clear of it, on one line at any width.
    for (const width of [320, 600, 720, size.width]) {
      await page.setViewportSize({ ...size, width });
      await expect
        .poll(() =>
          view.evaluate((pane) => {
            const [name, back] = [...pane.querySelectorAll("h3, button")]
              .slice(0, 2)
              .sort((a, b) => b.tagName.localeCompare(a.tagName))
              .map((one) => one.getBoundingClientRect());
            const box = pane.getBoundingClientRect();
            if (!name || !back) return;
            return {
              off: Math.abs(Math.round(name.left + name.right - box.left - box.right)),
              level: Math.round(name.top + name.bottom - back.top - back.bottom),
              clear: name.left >= back.right,
              height: name.height,
            };
          }),
        )
        .toEqual({ off: 0, level: 0, clear: true, height: 20 });
    }
    await expect.poll(() => boxOf(view.getByRole("button", { name: "Back" }))).toEqual(back);
    const name = await boxOf(view.getByRole("heading", { name: title, exact: true }));
    expect(name.x + name.width).toBeLessThan((await boxOf(button("Close"))).x);
    const content = view.locator("[data-bot-board] > *, :scope .chat-scroll > *").first();
    expect(Math.round((await boxOf(content)).y - back.y - back.height)).toBe(gap);
    if (confirm) {
      const box = await boxOf(view.getByRole("button", { name: confirm, exact: true }));
      const pane = await boxOf(view);
      expect(Math.round(pane.x + pane.width - box.x - box.width)).toBe(20);
      expect(Math.round(pane.y + pane.height - box.y - box.height)).toBe(20);
    }
    await page.keyboard.press("Escape");
    await expect(view).toHaveCount(0);
  };
  await button("Customize character").click();
  await check("Customize character", "Save character");
  await button("Change bot model").click();
  await check("Choose a model");
  await dialog.getByRole("tab", { name: "Access" }).click();
  await button("Manage access").click();
  await check("Manage access", "Save");
  await dialog.getByRole("tab", { name: "Automations" }).click();
  await button("New automation").click();
  await check("New automation", "Create automation");
  await dialog.getByRole("option", { name: "relay" }).click();
  await button("Share with teammates").click();
  await check("Share with teammates", "Save");
});

test("a character's choices are blocks under a preview that stays in view", async ({ page }) => {
  await manageBots(page, { bots: [{ name: "scout" }, { name: "planner" }] });
  await page.goto("/");
  await openStudio(page);
  await manageRow(page).click();
  const dialog = page.getByRole("dialog", { name: "Manage bots" });
  await opened(dialog);
  const parts = async (header: Locator) => {
    const top = await boxOf(header);
    const name = await boxOf(header.getByRole("heading"));
    return { x: name.x, y: name.y - top.y, height: top.height };
  };
  const tabs = await parts(dialog.locator("header:visible").last());
  const block = await boxOf(dialog.locator("[data-settings-card]:visible").first());
  await dialog.getByRole("button", { name: "Customize character", exact: true }).click();
  const view = dialog.getByRole("region", { name: "Customize character", exact: true });
  const preview = view.locator("header");
  // The bot's header as over the tabs, without what opens this.
  await expect(preview.getByRole("button")).toHaveCount(0);
  expect(await parts(preview)).toEqual(tabs);
  const place = await boxOf(preview);

  const groups = view.locator("[data-page-section]");
  await expect(groups.getByRole("heading")).toHaveText(["Body", "Color", "Material", "Face"]);
  const spacing = await groups.evaluateAll((all) =>
    all.map((group, at) => {
      const [row, card] = ["[data-title-row]", "[data-settings-card]"].map((part) =>
        group.querySelector(part)?.getBoundingClientRect(),
      );
      const before = all[at - 1]?.getBoundingClientRect().bottom;
      return {
        under: Math.round((card?.top ?? 0) - (row?.bottom ?? 0)),
        apart: before && Math.round((row?.top ?? 0) - before),
        left: card?.left,
        width: card?.width,
      };
    }),
  );
  const edges = { under: 12, left: block.x, width: block.width };
  expect(spacing).toEqual([
    { ...edges, apart: undefined },
    ...[1, 2, 3].map(() => ({ ...edges, apart: 32 })),
  ]);

  // Choosing moves nothing: every tile and swatch keeps its size and its place.
  const choices = (name: string) =>
    view
      .getByRole("radiogroup", { name })
      .locator("label")
      .evaluateAll((all) =>
        all.map((one) => {
          const { x, y, width, height } = one.getBoundingClientRect();
          return [x, y, width, height].map(Math.round);
        }),
      );
  for (const [name, choice] of [
    ["Body", "Clover"],
    ["Color", "Violet"],
  ] as const) {
    const before = await choices(name);
    expect(before).toHaveLength(12);
    expect(new Set(before.map(([, , width, height]) => [width, height].join())).size).toBe(1);
    await view.getByRole("radio", { name: choice }).check({ force: true });
    expect(await choices(name)).toEqual(before);
  }
  const swatches = await choices("Color");
  const steps = swatches.slice(1).map(([x = 0], at) => x - (swatches[at]?.[0] ?? 0));
  expect(new Set(steps)).toEqual(new Set([30]));

  await view.getByRole("radiogroup", { name: "Color" }).hover();
  await page.mouse.wheel(0, 2000);
  await expect(view.getByRole("radiogroup", { name: "Face" })).toBeInViewport({ ratio: 1 });
  expect(await boxOf(preview)).toEqual(place);
  await expect(view.locator("[data-edge-fade]")).toHaveAttribute("data-fade-end", "false");
});
