import { expect, test, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { drag, hold } from "./support/swipe";
import { LONG_REPLY_FLAG, longReplyId } from "../src/demo/fixtures";

// The app runs on iPad, so the workspace must use a landscape screen without stretching
// phone-shaped pieces across it: the chat keeps its readable column and sheets stay centered.
test.use({ viewport: { width: 1180, height: 820 } });

async function openDemoProject(page: Page, url = "/?view=workspaces") {
  await page.goto(url);
  await page.getByRole("button", { name: "Explore demo" }).click();
  return page.frameLocator('iframe[title="Concors project"]');
}

test("iPad keeps the chat and its sheets at a readable width", async ({ page }) => {
  const ui = await openDemoProject(page);
  await expect(ui.locator(".mobile-shell")).toBeVisible();

  const shell = await ui.locator(".mobile-shell").boundingBox();
  expect(shell).toMatchObject({ x: 0, y: 0, width: 1180, height: 820 });
  const composer = await ui.locator(".mobile-pane form").last().boundingBox();
  if (!composer) throw new Error("Missing composer");
  expect(composer.width).toBeLessThanOrEqual(768);
  // The sidebar stays beside the panes, which share what is left of the screen; the chat is
  // centered in its own.
  const sidebar = await ui.locator(".mobile-sidebar").boundingBox();
  expect(sidebar).toMatchObject({ x: 0, width: 256, height: 820 });
  await expect(ui.locator(".mobile-pane-column")).toHaveCount(2);
  const pane = await ui.locator(".mobile-pane-column").first().boundingBox();
  expect(pane?.x).toBe(256);
  expect(Math.abs((pane?.width ?? 0) - (1180 - 256) / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(composer.x + composer.width / 2 - (256 + 462 / 2))).toBeLessThanOrEqual(1);

  // A tablet keeps its project button and its row of tabs under it.
  const picker = await ui.locator(".mobile-header .mobile-picker").boundingBox();
  const strip = await ui.locator(".mobile-header .mobile-tab-strip").boundingBox();
  if (!picker || !strip) throw new Error("Missing header");
  expect(strip.y).toBeGreaterThanOrEqual(picker.y + picker.height);
  await ui.locator(".mobile-header .mobile-picker").click();
  const sheet = ui.locator("[data-mobile-drawer]");
  await expect(sheet).toBeVisible();
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox();
      return (
        box && {
          width: box.width,
          center: Math.round(box.x + box.width / 2),
          bottom: box.y + box.height,
        }
      );
    })
    .toEqual({ width: 600, center: 590, bottom: 820 });
  await page.screenshot({ path: test.info().outputPath("ipad-sheet.png") });

  await page.setViewportSize({ width: 820, height: 1180 });
  await expect.poll(async () => (await sheet.boundingBox())?.width).toBe(600);
});

test("a phone's sheets still span the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const ui = await openDemoProject(page);
  await ui.locator(".mobile-pane .message-list-trigger").click();
  await expect
    .poll(async () => (await ui.locator("[data-mobile-drawer]").boundingBox())?.width)
    .toBe(390);
});

// iPhone Duo window sizes and safe areas, in points.
const duo = {
  unfoldedLandscape: { width: 951, height: 669, safe: { top: 0, bottom: 34, left: 0, right: 84 } },
  unfoldedPortrait: { width: 669, height: 951, safe: { top: 82, bottom: 34, left: 0, right: 0 } },
  foldedLandscape: { width: 678, height: 466, safe: { top: 0, bottom: 34, left: 0, right: 84 } },
  // Closed and upright, the clock keeps its place in a strip down the right edge.
  foldedPortrait: { width: 466, height: 678, safe: { top: 0, bottom: 34, left: 0, right: 84 } },
};

type DuoPose = (typeof duo)[keyof typeof duo];

/** `turned` is the pose a test turns the phone to, whose safe area the window then reports. */
async function openDuo(page: Page, pose: DuoPose, turned?: DuoPose, url?: string) {
  await page.setViewportSize({ width: pose.width, height: pose.height });
  await page.addInitScript(
    ({ pose, turned }) => {
      window.addEventListener("message", (event) => {
        const message = event.data?.concorsMobile;
        if (window.parent !== window && message?.type === "state") {
          // Intermediate widths during a turn still have the landscape safe area.
          const landscape = window.innerWidth > window.innerHeight;
          message.state.safeArea =
            turned && landscape === turned.width > turned.height ? turned.safe : pose.safe;
        }
      });
    },
    { pose, turned },
  );
  const ui = await openDemoProject(page, url);
  await expect(ui.locator(".mobile-shell")).toBeVisible();
  return ui;
}

for (const [name, pose, sidebarWidth] of [
  ["on its side", duo.unfoldedLandscape, 256],
  ["upright", duo.unfoldedPortrait, 256],
] as const)
  test(`an unfolded iPhone Duo ${name} keeps the sidebar beside the chat`, async ({ page }) => {
    const ui = await openDuo(page, pose);
    const sidebar = ui.locator(".mobile-sidebar");
    await expect(sidebar).toHaveAttribute("aria-hidden", "false");
    expect(await sidebar.boundingBox()).toMatchObject({ x: 0, width: sidebarWidth });
    expect(await ui.locator(".mobile-workspace").boundingBox()).toMatchObject({
      x: sidebarWidth,
      width: pose.width - sidebarWidth,
    });
    // Nothing opens the sidebar over the chat, and both panes work at once.
    await expect(ui.locator(".mobile-scrim")).toHaveCount(0);
    const composer = await ui.locator(".mobile-pane form").last().boundingBox();
    if (!composer) throw new Error("Missing composer");
    expect(composer.x).toBeGreaterThanOrEqual(sidebarWidth);
    expect(composer.x + composer.width).toBeLessThanOrEqual(pose.width - pose.safe.right);
    await page.screenshot({ path: test.info().outputPath("duo-chat.png") });
    await sidebar.getByRole("button", { name: "Pull requests", exact: true }).click();
    await expect(ui.getByRole("heading", { name: "Pull requests" })).toBeVisible();
    await expect(sidebar).toHaveAttribute("aria-hidden", "false");
    await page.screenshot({ path: test.info().outputPath("duo-pull-requests.png") });
  });

/** Starts a chat in a new tab from the project's menu in the sidebar, where a Duo with no bar has it. */
async function newChatFromSidebar(ui: FrameLocator) {
  await ui
    .locator(".mobile-sidebar [data-workspace-row]")
    .first()
    .getByRole("button")
    .last()
    .click();
  await ui.getByRole("menuitem", { name: "New tab", exact: true }).click();
  const sheet = ui.getByRole("dialog", { name: "New tab", exact: true });
  await sheet.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(sheet).toHaveCount(0);
}

/** Picks an item of the menu beside a pane's row in the sidebar. */
async function sidebarMenu(ui: FrameLocator, row: Locator, item: string) {
  await row
    .locator("xpath=..")
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await ui.getByRole("dialog").getByRole("menuitem", { name: item, exact: true }).click();
}

test("an unfolded iPhone Duo on its side shows the project's panes side by side", async ({
  page,
}) => {
  const ui = await openDuo(page, duo.unfoldedLandscape);
  const columns = ui.locator(".mobile-pane-column");
  await expect(columns).toHaveCount(2);
  const [left, right] = await Promise.all([
    columns.nth(0).boundingBox(),
    columns.nth(1).boundingBox(),
  ]);
  if (!left || !right) throw new Error("Missing panes");
  // Both are whole panes, a phone's width or close to it, between the sidebar and the safe area.
  expect(left.x).toBe(256);
  expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
  expect(left.width).toBeGreaterThanOrEqual(300);
  expect(Math.round(right.x + right.width)).toBe(951 - duo.unfoldedLandscape.safe.right);
  await expect(columns.nth(0).locator("form")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("duo-side-by-side.png") });

  // The demo has one chat, so the other side is its terminal. Touching it makes it the selected
  // pane without moving either, and the sidebar, with no tabs over the chat, says which it is.
  const profiles = () =>
    columns.evaluateAll((panes) => panes.map((pane) => (pane as HTMLElement).dataset.paneProfile));
  expect(await profiles()).toEqual(["chat", "shell"]);
  const chatRow = ui.locator(".mobile-sidebar [data-sidebar-session]");
  const terminalRow = ui.locator(".mobile-sidebar [data-sidebar-pane]");
  await expect(chatRow).toHaveAttribute("aria-current", "true");
  await columns.nth(1).click({ position: { x: 40, y: 300 } });
  await expect(terminalRow).toHaveAttribute("aria-current", "true");
  await expect(columns).toHaveCount(2);
  await expect(columns.nth(1)).toHaveCSS("outline-style", "solid");
  expect((await columns.nth(0).boundingBox())?.x).toBe(256);
  await chatRow.click();
  await expect(columns.nth(1)).not.toHaveAttribute("data-focused-terminal");
  await expect(chatRow).toHaveAttribute("aria-current", "true");
  expect(await profiles()).toEqual(["chat", "shell"]);

  // With a second chat each side holds a chat, and the terminal waits behind its row.
  await newChatFromSidebar(ui);
  await expect.poll(profiles).toEqual(["chat", "chat"]);
  await expect(columns.nth(0).locator("form")).toBeVisible();
  await expect(columns.nth(1).locator("form")).toBeVisible();
  // The panes say which side the next tab takes: the other chat's composer steps back, and a
  // touch on its side swaps them.
  const faded = () =>
    columns.evaluateAll((panes) =>
      panes.map((pane) => getComputedStyle(pane.querySelector("form") ?? pane).opacity),
    );
  const sides = await faded();
  expect([...sides].sort()).toEqual(["0.72", "1"]);
  // Only the selected side's composer has a filled button, whatever that button does.
  const faces = await columns.evaluateAll((panes) =>
    panes.map(
      (pane) =>
        getComputedStyle(pane.querySelector(".mobile-composer-primary button") ?? pane)
          .backgroundColor,
    ),
  );
  expect(faces[0]).not.toBe(faces[1]);
  await columns.nth(sides.indexOf("0.72")).click({ position: { x: 40, y: 300 } });
  await expect.poll(faded).toEqual([...sides].reverse());
  await columns.nth(sides.indexOf("1")).click({ position: { x: 40, y: 300 } });
  await expect.poll(faded).toEqual(sides);
  await page.screenshot({ path: test.info().outputPath("duo-chat-per-side.png") });

  // Its row shows the terminal in the selected chat's place, beside the other chat, and going
  // back to a chat puts a chat on both sides again.
  const ids = () =>
    columns.evaluateAll((panes) => panes.map((pane) => (pane as HTMLElement).dataset.paneId));
  const selected = await ui.locator(".mobile-pane").getAttribute("data-pane-id");
  const before = await ids();
  const at = before.indexOf(selected ?? "");
  expect(at).toBeGreaterThanOrEqual(0);
  await terminalRow.click();
  await expect.poll(async () => (await profiles())[at]).toBe("shell");
  expect((await ids())[1 - at]).toBe(before[1 - at]);
  expect((await profiles())[1 - at]).toBe("chat");
  await columns.nth(1 - at).click({ position: { x: 40, y: 300 } });
  await expect(terminalRow).not.toHaveAttribute("aria-current", "true");
  await expect.poll(profiles).toEqual(["chat", "chat"]);
  expect((await ids())[1 - at]).toBe(before[1 - at]);
});

async function center(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("Missing drag target");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("an iPad takes a dragged tab on either side and keeps it there", async ({ page }) => {
  // Many real gestures, each waited out.
  test.slow();
  // An iPad keeps its bar and the tabs in it, which drag onto a side.
  const ui = await openDemoProject(page);
  const columns = ui.locator(".mobile-pane-column");
  const tabs = ui.locator(".mobile-tab-strip [data-pane-choice]");
  const drop = ui.getByTestId("tab-drop");
  const profiles = () =>
    columns.evaluateAll((panes) => panes.map((pane) => (pane as HTMLElement).dataset.paneProfile));
  const ids = () =>
    columns.evaluateAll((panes) => panes.map((pane) => (pane as HTMLElement).dataset.paneId));
  await ui
    .locator(".mobile-tab-strip")
    .getByRole("button", { name: "New tab", exact: true })
    .click();
  await ui
    .getByRole("dialog", { name: "New tab", exact: true })
    .getByRole("button", { name: "New chat", exact: true })
    .click();
  await expect(tabs).toHaveCount(3);
  await expect.poll(profiles).toEqual(["chat", "chat"]);
  const [first, second] = await ids();

  // Pulled down out of the strip, the terminal's tab shows both sides, marks the one under the
  // finger, and lands there.
  await drag(page, await center(tabs.nth(1)), await center(columns.nth(0)), {
    held: async () => {
      await expect(drop.locator("[data-side]")).toHaveCount(2);
      await expect(drop.locator('[data-side="left"]')).toHaveAttribute("data-over", "");
      await expect(drop.locator('[data-side="right"]')).not.toHaveAttribute("data-over");
      await page.screenshot({ path: test.info().outputPath("duo-drag-left.png") });
    },
  });
  await expect(drop).toHaveCount(0);
  await expect.poll(profiles).toEqual(["shell", "chat"]);
  await expect(tabs.nth(1)).toHaveAttribute("aria-pressed", "true");
  expect((await ids())[1]).toBe(second);
  // Placed there, it stays when the other side is touched; a terminal a tap showed would give
  // way to a chat.
  await columns.nth(1).click({ position: { x: 40, y: 300 } });
  await expect(tabs.nth(1)).toHaveAttribute("aria-pressed", "false");
  expect(await profiles()).toEqual(["shell", "chat"]);
  const terminal = (await ids())[0];

  // Dragged across after a rest, a tab that is showing swaps the two sides.
  await drag(page, await center(tabs.nth(1)), await center(columns.nth(1)), { rest: 300 });
  await expect.poll(ids).toEqual([second, terminal]);

  // Let go over the header, the tab goes nowhere.
  const header = await center(ui.locator("#mobile-sidebar-toggle"));
  await drag(page, await center(tabs.nth(0)), { x: header.x, y: header.y }, { rest: 300 });
  await expect(drop).toHaveCount(0);
  expect(await ids()).toEqual([second, terminal]);

  // A tap still takes the side last used.
  await tabs.nth(0).click();
  await expect.poll(ids).toEqual([second, first]);
  await drag(page, await center(tabs.nth(1)), await center(columns.nth(0)));
  await expect.poll(ids).toEqual([terminal, first]);

  // Holding a tab still opens its menu, which offers the same.
  const menu = ui.getByRole("dialog");
  // The menu reaches up under the finger: lifting it, however late, picks nothing there.
  await hold(page, await center(tabs.nth(2)), 1500);
  await page.waitForTimeout(500);
  await expect(menu.getByRole("menuitem", { name: "Show on left" })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Show on right" }).click();
  await expect.poll(ids).toEqual([terminal, second]);
  await page.screenshot({ path: test.info().outputPath("duo-placed.png") });
});

test("an unfolded iPhone Duo on its side puts a tab on either side from its menu in the sidebar", async ({
  page,
}) => {
  const ui = await openDuo(page, duo.unfoldedLandscape);
  const columns = ui.locator(".mobile-pane-column");
  const terminalRow = ui.locator(".mobile-sidebar [data-sidebar-pane]");
  const profiles = () =>
    columns.evaluateAll((panes) => panes.map((pane) => (pane as HTMLElement).dataset.paneProfile));
  const ids = () =>
    columns.evaluateAll((panes) => panes.map((pane) => (pane as HTMLElement).dataset.paneId));
  await newChatFromSidebar(ui);
  await expect.poll(profiles).toEqual(["chat", "chat"]);
  const [, second] = await ids();

  // The terminal's menu puts it on the left, selected, and the other side stays as it was.
  await sidebarMenu(ui, terminalRow, "Show on left");
  await expect.poll(profiles).toEqual(["shell", "chat"]);
  await expect(terminalRow).toHaveAttribute("aria-current", "true");
  expect((await ids())[1]).toBe(second);
  // Placed there, it stays when the other side is touched; a terminal a tap showed would give
  // way to a chat.
  await columns.nth(1).click({ position: { x: 40, y: 300 } });
  await expect(terminalRow).not.toHaveAttribute("aria-current", "true");
  expect(await profiles()).toEqual(["shell", "chat"]);
  const terminal = (await ids())[0];

  // The menu says where it is, and sends it across: the two sides swap.
  await terminalRow
    .locator("xpath=..")
    .getByRole("button", { name: /^Actions for/ })
    .click();
  const menu = ui.getByRole("dialog");
  await expect(menu.getByRole("menuitem", { name: "Show on left" })).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath("duo-place-menu.png") });
  await menu.getByRole("menuitem", { name: "Show on right" }).click();
  await expect.poll(ids).toEqual([second, terminal]);
  await page.screenshot({ path: test.info().outputPath("duo-placed.png") });
});

test("an iPhone Duo keeps a placed tab's side through a fold and a restart", async ({ page }) => {
  const ui = await openDuo(page, duo.unfoldedLandscape);
  const columns = ui.locator(".mobile-pane-column");
  const profiles = () =>
    columns.evaluateAll((panes) => panes.map((pane) => (pane as HTMLElement).dataset.paneProfile));
  await expect.poll(profiles).toEqual(["chat", "shell"]);
  await sidebarMenu(ui, ui.locator(".mobile-sidebar [data-sidebar-pane]"), "Show on left");
  await expect.poll(profiles).toEqual(["shell", "chat"]);
  const terminal = await columns.nth(0).getAttribute("data-pane-id");

  // Folded there is one pane; unfolded again, the sides are as left.
  await page.setViewportSize({
    width: duo.foldedLandscape.width,
    height: duo.foldedLandscape.height,
  });
  await expect(columns).toHaveCount(1);
  await page.setViewportSize({
    width: duo.unfoldedLandscape.width,
    height: duo.unfoldedLandscape.height,
  });
  await expect.poll(profiles).toEqual(["shell", "chat"]);

  // The phone keeps the sides, so a restart shows them as they were.
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("concors.mobile.appearance.v1")))
    .toMatch(new RegExp(`"placed":\\[[^\\]]*"${terminal}"`));
  await page.reload();
  await page.getByRole("button", { name: "Explore demo" }).click();
  await expect.poll(profiles).toEqual(["shell", "chat"]);
});

test("a closed iPhone Duo held upright puts the chat's buttons in the strip under the clock", async ({
  page,
}) => {
  const pose = duo.foldedPortrait;
  const ui = await openDuo(page, pose);
  const column = pose.width - pose.safe.right;
  const box = async (selector: string) => {
    const found = await ui.locator(selector).first().boundingBox();
    if (!found) throw new Error(`Missing ${selector}`);
    return found;
  };
  // No bar over the chat: no project picker and no tabs, and the chat starts at the top edge.
  await expect(ui.locator(".mobile-header .mobile-picker")).toHaveCount(0);
  await expect(ui.locator(".mobile-header [data-pane-choice]").first()).toBeHidden();
  expect((await box(".mobile-header")).height).toBe(0);
  expect((await box('.mobile-pane [aria-label="Chat timeline"]')).y).toBe(0);
  // Nothing stands over the chat's top there, so it has no fade: the text is whole to the edge.
  const fade = ui.locator(".mobile-pane .chat-timeline-shell .ds-edge-fade");
  expect(
    await fade.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.getPropertyValue("--edge-inset-start"), style.getPropertyValue("--edge-start")];
    }),
  ).toEqual(["0px", "0px"]);
  await expect(fade.locator('> [data-edge-blur="start"]')).toBeHidden();
  // The sidebar's button and "…" stand in the strip, one under the other, below the clock. Files,
  // changes and message navigation are under "…", not buttons of their own.
  const strip = [
    await box("#mobile-sidebar-toggle"),
    await box(".mobile-header .mobile-strip-more"),
  ];
  for (const selector of [
    "#mobile-files-toggle",
    '.mobile-header [aria-label="Changes"]',
    ".mobile-pane .message-list-trigger",
  ])
    await expect(ui.locator(selector).first()).toBeHidden();
  let foot = 160;
  for (const button of strip) {
    expect(button.x).toBeGreaterThanOrEqual(column);
    expect(button.x + button.width).toBeLessThanOrEqual(pose.width);
    expect(button.y).toBeGreaterThanOrEqual(foot);
    foot = button.y + button.height;
    // They line up under the clock, which iOS centres 6pt inward of the column's middle.
    expect(button.x + button.width / 2).toBe(column + pose.safe.right / 2 - 6);
  }
  // The reply box ends where the messages do, one row of controls thick.
  const composer = await box(".mobile-pane .mobile-composer");
  expect(composer.x + composer.width).toBeLessThanOrEqual(column);
  expect(composer.height).toBe(50);
  // Under the reply box is the home indicator's 21pt and the footer's 4, as on its side; over the
  // first row is the pane's gap alone.
  expect(
    await ui
      .locator(".mobile-pane form")
      .last()
      .evaluate((form) => Math.round(window.innerHeight - form.getBoundingClientRect().bottom)),
  ).toBe(25);
  expect(
    await ui
      .locator('.mobile-pane [aria-label="Chat timeline"]')
      .evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingTop)),
  ).toBe(12);
  const timeline = ui.locator('.mobile-pane [aria-label="Chat timeline"]');
  expect(
    await timeline.evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingRight)),
  ).toBe(pose.safe.right);
  // Scrolled up, Latest is the arrow in the strip, not a pill over the lines.
  const latest = ui.locator(".mobile-pane [data-chat-latest] button");
  await page.mouse.move(180, 350);
  await expect(async () => {
    await page.mouse.wheel(0, -420);
    await expect(latest).toBeVisible({ timeout: 1000 });
  }).toPass();
  const arrow = await box(".mobile-pane [data-chat-latest] button");
  expect(arrow.x).toBeGreaterThanOrEqual(column);
  expect(arrow.width).toBe(44);
  // It is the last button under the clock, below "…", however tall the footer, and clear of the
  // places at the strip's foot.
  expect(arrow.y).toBeGreaterThanOrEqual(foot);
  expect(arrow.y + arrow.height).toBeLessThanOrEqual(
    (await box(".mobile-header .mobile-places")).y,
  );
  const prompts = await box(".mobile-pane [data-chat-prompts]");
  expect(prompts.height).toBeGreaterThan(0);
  expect(prompts.x + prompts.width).toBeLessThanOrEqual(column);
  // Typing takes the strip's height for the keyboard and the composer, which would cover buttons
  // placed from its top: they step aside, and Latest goes back above the composer.
  await ui.locator(".mobile-pane [data-agent-composer]").click();
  await expect(ui.locator('.mobile-pane form[data-expanded="true"]')).toBeVisible();
  await page.setViewportSize({ width: pose.width, height: pose.height - 290 });
  for (const selector of [
    "#mobile-sidebar-toggle",
    ".mobile-header .mobile-strip-more",
    ".mobile-header .mobile-places",
  ])
    await expect(ui.locator(selector).first()).toBeHidden();
  await expect(latest).toBeVisible();
  // Typed in, the buttons have stepped aside and the reply box takes the full width.
  const typing = await box(".mobile-pane .mobile-composer");
  expect(typing.x + typing.width).toBeGreaterThan(column);
  const pill = await box(".mobile-pane [data-chat-latest] button");
  expect(pill.y + pill.height).toBeLessThanOrEqual(typing.y);
  expect(pill.y).toBeGreaterThanOrEqual(0);
  // They come back with the keyboard gone.
  await page.setViewportSize({ width: pose.width, height: pose.height });
  await ui
    .locator('.mobile-pane [aria-label="Chat timeline"]')
    .click({ position: { x: 40, y: 200 } });
  await expect(ui.locator('.mobile-pane form[data-expanded="true"]')).toHaveCount(0);
  await expect(ui.locator(".mobile-header .mobile-strip-more")).toBeVisible();
  await expect(ui.locator(".mobile-header .mobile-places")).toBeVisible();
  // With no tabs over the chat, the sidebar lists the tab's chat and terminal and says which is on
  // screen; its project menu opens New tab.
  await ui.locator("#mobile-sidebar-toggle").click();
  const sidebar = ui.locator(".mobile-sidebar");
  const terminal = sidebar.locator("[data-sidebar-pane]");
  await expect(sidebar.locator("[data-sidebar-session]")).toHaveAttribute("aria-current", "true");
  await terminal.click();
  await expect(ui.locator(".mobile-pane-column").filter({ visible: true })).toHaveAttribute(
    "data-pane-profile",
    "shell",
  );
  // A terminal starts a pane's gap under the top edge, where the bar was.
  expect(
    await ui
      .locator(".mobile-pane")
      .evaluate((node) => Number.parseFloat(getComputedStyle(node).paddingTop)),
  ).toBe(12);
});

test("a closed iPhone Duo held upright moves between the chat, the bots and Tasks from one pill", async ({
  page,
}) => {
  // Every place, the sheet and the sidebar, each waited out.
  test.slow();
  const pose = duo.foldedPortrait;
  const ui = await openDuo(page, pose, undefined, "/?view=workspaces&demo-bot");
  const column = pose.width - pose.safe.right;
  const places = ui.locator(".mobile-header .mobile-places");
  const current = (scope: Locator) => scope.locator('[aria-current="page"]');
  // The pill stands at the strip's foot, centred under the clock, its foot level with the reply
  // box's: three 44pt places, with the open chat's marked.
  await expect(places.getByRole("button")).toHaveCount(3);
  const pill = await places.boundingBox();
  const composer = await ui.locator(".mobile-pane .mobile-composer").boundingBox();
  if (!pill || !composer) throw new Error("Missing the places or the reply box");
  expect(pill.x).toBeGreaterThanOrEqual(column);
  expect(pill.x + pill.width).toBeLessThanOrEqual(pose.width);
  expect(pill.x + pill.width / 2).toBe(column + pose.safe.right / 2 - 6);
  expect(Math.abs(pill.y + pill.height - (composer.y + composer.height))).toBeLessThanOrEqual(2);
  for (const place of await places.getByRole("button").all())
    expect(await place.boundingBox()).toMatchObject({ width: 44, height: 44 });
  await expect(current(places)).toHaveAccessibleName("Home");
  await page.screenshot({ path: test.info().outputPath("places-chat.png") });

  // "…" opens the chat's files, changes and messages.
  await ui.locator(".mobile-header .mobile-strip-more").click();
  await expect(ui.getByRole("menuitem")).toHaveText(["Files", "Changes", "Messages"]);
  await ui.getByRole("menuitem", { name: "Messages" }).click();
  await expect(ui.getByRole("dialog", { name: "Your messages" })).toBeVisible();
  // However each closes, focus is back on "…": the buttons these would return it to are out of
  // sight, and nothing on a closed Duo may leave the keyboard on the page's body.
  const more = ui.locator(".mobile-header .mobile-strip-more");
  const messages = ui.getByRole("dialog", { name: "Your messages" });
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.click();
  await ui.getByRole("menuitem", { name: "Messages" }).click();
  await messages.getByRole("button", { name: "Close messages" }).click();
  await expect(more).toBeFocused();
  await more.click();
  await ui.getByRole("menuitem", { name: "Messages" }).click();
  await messages.locator("button:not([aria-label])").first().click();
  await expect(messages).toBeHidden();
  await expect(more).toBeFocused();

  const files = ui.locator("#mobile-project-files");
  await more.click();
  await ui.getByRole("menuitem", { name: "Files" }).click();
  await ui.getByRole("button", { name: "Back to chat" }).click();
  await expect(more).toBeFocused();
  await more.click();
  await ui.getByRole("menuitem", { name: "Files" }).click();
  await expect(files.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.click();
  await ui.getByRole("menuitem", { name: "Files" }).click();
  await expect(files.locator(":focus")).toHaveCount(1);
  await ui
    .locator("body")
    .evaluate(() =>
      document.dispatchEvent(new CustomEvent("concors-native-swipe", { detail: "right" })),
    );
  await expect(files).toHaveAttribute("data-open", "false");
  await expect(more).toBeFocused();

  // Changes opens beside the chat and takes no focus of its own, so "…" keeps it.
  const changes = ui.locator('.mobile-pane [aria-label="Changes"]').first();
  await more.click();
  await ui.getByRole("menuitem", { name: "Changes" }).click();
  await expect(changes).toBeVisible();
  await expect(more).toBeFocused();
  await more.click();
  await ui.getByRole("menuitem", { name: "Changes" }).click();
  await expect(changes).toBeHidden();
  await expect(more).toBeFocused();
  // Escape closes it from "…" too, where focus is left once it opens.
  await more.click();
  await ui.getByRole("menuitem", { name: "Changes" }).click();
  await expect(changes).toBeVisible();
  await expect(more).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(changes).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await ui.getByRole("menuitem", { name: "Changes" }).click();
  await changes.getByRole("button", { name: "Close changes" }).click();
  await expect(changes).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await ui.getByRole("menuitem", { name: "Changes" }).click();
  await changes.getByRole("button", { name: "Close changes" }).focus();
  await page.keyboard.press("Escape");
  await expect(changes).toBeHidden();
  await expect(more).toBeFocused();

  // Tasks keeps the pill in place and marks itself; the sidebar's button stays under the clock and
  // "…" goes, with no chat for it to act on.
  await places.getByRole("button", { name: "Tasks" }).click();
  await expect(ui.locator("[data-team-page]")).toBeVisible();
  await expect(current(places)).toHaveAccessibleName("Tasks");
  expect(await places.boundingBox()).toEqual(pill);
  const pageTitle = await ui.locator(".mobile-header h1").boundingBox();
  await expect(ui.locator(".mobile-header .mobile-strip-more")).toHaveCount(0);
  const menu = await ui.locator("#mobile-sidebar-toggle").boundingBox();
  expect(menu).toMatchObject({ x: pill.x + 4, y: 164 });
  // Filter and view stand on the title's row and end where the groups do, so no row of their own
  // is left empty above the first group.
  const title = await ui.locator(".mobile-header h1").boundingBox();
  const view = await ui.getByRole("group", { name: "Personal task view" }).boundingBox();
  const group = await ui.locator("[data-team-page] section").first().boundingBox();
  if (!title || !view || !group) throw new Error("Tasks has no title, view or group on screen");
  expect(Math.abs(view.y + view.height / 2 - (title.y + title.height / 2))).toBeLessThanOrEqual(1);
  expect(view.x + view.width).toBe(group.x + group.width);
  expect(group.y - (view.y + view.height)).toBeLessThan(44);
  expect(group.y).toBeGreaterThanOrEqual(view.y + view.height);
  // The first group starts where the title's row ends, less 16pt of the row's foot, with no padding
  // of the list's own over it.
  const header = await ui.locator(".mobile-header").boundingBox();
  expect(group.y).toBe((header?.y ?? 0) + (header?.height ?? 0) - 16);
  // Nothing of it is cut off, nor of its focus ring: the list it scrolls in starts 4pt over it.
  const room = await ui.locator("[data-task-groups]").boundingBox();
  expect(room?.y).toBe(group.y - 4);
  // The group's name starts on the title's edge, 4pt into the title's box.
  const mark = await ui.locator("[data-team-page] section h3 svg").first().boundingBox();
  expect(mark?.x).toBe(title.x + 4);
  await ui.getByRole("group", { name: "Personal task view" }).getByRole("button").first().click();
  await expect(ui.getByPlaceholder("Add filter…")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.screenshot({ path: test.info().outputPath("places-tasks.png") });

  // The bots open as a sheet with the pill still there, the bots marked.
  await places.getByRole("button", { name: /^Bots/ }).click();
  const sheet = ui.getByRole("dialog", { name: "Bots" });
  await expect(sheet).toBeVisible();
  const over = sheet.locator(".mobile-places");
  await expect(current(over)).toHaveAccessibleName("Bots");
  await expect.poll(() => over.boundingBox()).toEqual(pill);
  await page.screenshot({ path: test.info().outputPath("places-bots.png") });
  // The sheet's title stands where a page's does and starts on its rows' edge, and its "×" ends
  // where the rows do.
  const sheetTitle = await sheet.getByRole("heading", { name: "Bots" }).boundingBox();
  const avatar = await sheet.locator("[data-bot-avatar]").first().boundingBox();
  const cross = await sheet
    .getByRole("button", { name: "Close bot chats" })
    .locator("svg")
    .boundingBox();
  const row = await sheet.locator("button", { hasText: "scout" }).boundingBox();
  if (!pageTitle || !sheetTitle || !avatar || !cross || !row)
    throw new Error("Missing a title, the bots' first row or its close button");
  expect(sheetTitle.x).toBe(avatar.x);
  expect(
    Math.abs(sheetTitle.y + sheetTitle.height / 2 - (pageTitle.y + pageTitle.height / 2)),
  ).toBeLessThanOrEqual(1);
  expect(cross.x + cross.width).toBe(row.x + row.width - 8);
  // The keyboard is in the sheet, on its pill, not on the page the sheet covers.
  await expect(over.getByRole("button", { name: "Bots" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet.locator(":focus")).toHaveCount(1);
  // The sidebar's button stays where it was, over the sheet that covers the header's own.
  const under = await ui.locator("#mobile-sidebar-toggle").boundingBox();
  const menuOver = sheet.getByRole("button", { name: "Open sidebar" });
  expect(await menuOver.boundingBox()).toEqual(under);

  // A bot's chat is a page: the bots stay marked, and with no "…" there its message navigation
  // stands in that place under the sidebar's button.
  await sheet.getByText("scout").click();
  await expect(sheet).toBeHidden();
  await expect(current(places)).toHaveAccessibleName(/^Bots/);
  await expect(ui.locator(".mobile-header .mobile-strip-more")).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("places-bot-chat.png") });
  await places.getByRole("button", { name: /^Bots/ }).click();
  await expect(sheet).toBeVisible();

  // Home closes the sheet and returns to the open chat.
  await over.getByRole("button", { name: "Home" }).click();
  await expect(sheet).toBeHidden();
  await expect(ui.locator('.mobile-pane [aria-label="Chat timeline"]')).toBeVisible();
  await expect(current(places)).toHaveAccessibleName("Home");

  // The sidebar's button over the sheet closes it and opens the sidebar.
  await places.getByRole("button", { name: /^Bots/ }).click();
  await menuOver.click();
  await expect(sheet).toBeHidden();
  await expect(ui.locator(".mobile-sidebar")).toHaveAttribute("aria-hidden", "false");
  await page.screenshot({ path: test.info().outputPath("places-bots-sidebar.png") });
});

test("an unfolded iPhone Duo upright shows one pane beside the sidebar", async ({ page }) => {
  const ui = await openDuo(page, duo.unfoldedPortrait);
  await expect(ui.locator(".mobile-pane-column")).toHaveCount(1);
});

test("an unfolded iPhone Duo held upright puts the header's controls beside the clock", async ({
  page,
}) => {
  const pose = duo.unfoldedPortrait;
  const ui = await openDuo(page, pose);
  const row = await ui.locator("#mobile-sidebar-toggle").boundingBox();
  const header = ui.locator(".mobile-header");
  const more = header.getByRole("button", { name: "More", exact: true });
  const end = await more.boundingBox();
  const head = await ui.locator(".mobile-sidebar-head > :first-child").boundingBox();
  if (!row || !end || !head) throw new Error("Missing header");
  // The sidebar's own controls sit in the status bar's strip. Beside the open sidebar the clock,
  // the signal and two live activities leave the chat's header no room there, so its row runs the
  // pane's whole width under the strip. The sidebar lists the tabs: the header keeps one row,
  // ending in one "…" that holds New tab, Changes and Files in place of a button each.
  expect(head.y + head.height).toBeLessThanOrEqual(pose.safe.top);
  expect(row.y).toBeGreaterThanOrEqual(pose.safe.top);
  expect(end.y).toBe(row.y);
  expect(end.x + end.width).toBeGreaterThan(pose.width - 228);
  expect(end.x + end.width).toBeLessThanOrEqual(pose.width - 12);
  await expect(header.locator(".mobile-tab-strip [data-pane-choice]").first()).toBeHidden();
  await expect(ui.locator("#mobile-files-toggle")).toBeHidden();
  await expect(header.getByRole("button", { name: "New tab", exact: true })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Changes", exact: true })).toHaveCount(0);
  await expect(
    ui.locator(".mobile-sidebar [data-sidebar-row]").filter({ visible: true }).first(),
  ).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("duo-upright-header.png") });
  // Collapsing the sidebar leaves the tabs out of the row the clock shares: it names the tab on
  // screen, in the room between the sidebar button and New tab, and is still one row.
  // The row moves up beside the clock; what was typed and where the chat was scrolled to stay.
  const draft = ui.locator(".mobile-pane form").last().getByRole("textbox");
  await draft.fill("Half a thought");
  const timeline = ui
    .locator('.mobile-pane [aria-label="Chat timeline"]')
    .filter({ visible: true });
  const fromEnd = () =>
    timeline.first().evaluate((list) => list.scrollHeight - list.clientHeight - list.scrollTop);
  const scrolled = await fromEnd();
  const collapse = ui.getByRole("button", { name: "Collapse sidebar", exact: true });
  await collapse.focus();
  await page.keyboard.press("Enter");
  await expect(ui.locator("#mobile-sidebar-toggle")).toBeFocused();
  await expect(draft).toHaveValue("Half a thought");
  expect(Math.abs((await fromEnd()) - scrolled)).toBeLessThanOrEqual(1);
  await draft.fill("");
  await expect(header.locator(".mobile-tab-strip [data-pane-choice]").first()).toBeHidden();
  const title = header.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(/\S/);
  const name = await title.boundingBox();
  const toggle = await ui.locator("#mobile-sidebar-toggle").boundingBox();
  const moved = await more.boundingBox();
  const pill = await title.getByRole("button").boundingBox();
  if (!name || !toggle || !moved || !pill) throw new Error("Missing title");
  expect(name.x).toBeGreaterThanOrEqual(toggle.x + toggle.width);
  expect(name.x + name.width).toBeLessThanOrEqual(moved.x);
  // Share is a row behind "…" where the chat can be shared, never a button that pushes the name
  // further aside.
  await expect(header.locator("[data-chat-access]")).toBeHidden();
  // The clock, the signal and two live activities take the corner, so the name gives up the middle
  // of the screen and stands as near it as "…" lets it.
  expect(pill.x + pill.width).toBeLessThanOrEqual(moved.x - 8);
  expect(moved.x + moved.width).toBeLessThanOrEqual(pose.width - 228);
  expect(moved.y + moved.height).toBeLessThanOrEqual(pose.safe.top);
  expect(toggle.y).toBeGreaterThanOrEqual(12);
  expect((await header.boundingBox())?.height).toBe(pose.safe.top);
  await page.screenshot({ path: test.info().outputPath("duo-upright-collapsed.png") });
  // With no tab to hold, the name opens the tab's menu, and a chevron beside it says so.
  const chevron = await title.locator("svg").boundingBox();
  if (!chevron) throw new Error("Missing chevron");
  expect(chevron.x + chevron.width).toBeLessThanOrEqual(moved.x);
  await title.getByRole("button").click();
  const menu = ui.getByRole("dialog");
  await expect(menu.getByRole("menuitem", { name: "Close tab", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  // "…" opens one sheet with what had a button each, and each row does what its button did. The
  // New tab sheet gives focus back to "…" when it closes.
  await more.click();
  const sheet = ui.getByRole("dialog", { name: "More", exact: true });
  await expect(sheet.getByRole("menuitem")).toHaveText([
    /^New tab$/,
    /^Changes/,
    /^Files$/,
    /^Messages$/,
  ]);
  await page.screenshot({ path: test.info().outputPath("duo-upright-more.png") });
  await sheet.getByRole("menuitem", { name: "New tab", exact: true }).click();
  await expect(ui.getByRole("dialog", { name: "New tab", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await more.click();
  await sheet.getByRole("menuitem", { name: "Changes" }).click();
  const changes = ui.getByRole("complementary", { name: "Changes" });
  await expect(changes).toBeVisible();
  await expect(more).toBeFocused();
  await changes.getByRole("button", { name: "Close changes", exact: true }).click();
  await expect(more).toBeFocused();
  // Escape closes the panel while focus is still on "…", which opened it.
  await more.click();
  await sheet.getByRole("menuitem", { name: "Changes" }).click();
  await expect(changes).toBeVisible();
  await expect(more).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(changes).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await sheet.getByRole("menuitem", { name: "Files", exact: true }).click();
  await expect(ui.locator("#mobile-project-files")).toBeVisible();
  await ui
    .locator("#mobile-project-files")
    .getByRole("button", { name: "Back to chat", exact: true })
    .click();
  await expect(more).toBeFocused();
  // The sidebar it opens again lists the tabs, and the title leaves with it.
  await ui.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await expect(title).toHaveCount(0);
});

// An unfolded phone on its side has its clock down the right edge, so it has no bar over the chat
// either: the project's buttons are under the clock and the docked sidebar picks the tab.
for (const [name, collapse] of [
  ["on its side", false],
  ["on its side with the sidebar collapsed", true],
] as const)
  test(`an unfolded iPhone Duo ${name} has no bar over the chat`, async ({ page }) => {
    const pose = duo.unfoldedLandscape;
    const ui = await openDuo(page, pose);
    if (collapse) await ui.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    const header = ui.locator(".mobile-header");
    await expect(header.locator(".mobile-picker")).toHaveCount(0);
    await expect(header.locator("[data-pane-choice]").first()).toBeHidden();
    expect((await header.boundingBox())?.height).toBe(0);
    // Sidebar, files and changes stand under the clock, one over the next, inside the strip.
    const boxes = [];
    for (const button of [
      ui.locator("#mobile-sidebar-toggle"),
      ui.locator("#mobile-files-toggle"),
      header.getByRole("button", { name: "Changes", exact: true }),
    ]) {
      const box = await button.boundingBox();
      if (!box) throw new Error("Missing a button under the clock");
      boxes.push(box);
    }
    expect(boxes.map((box) => box.y)).toEqual([164, 216, 268]);
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(pose.width - pose.safe.right);
      expect(box.x + box.width).toBeLessThanOrEqual(pose.width);
    }
    // Both panes start at the top edge.
    for (const column of await ui.locator(".mobile-pane-column").all())
      expect((await column.boundingBox())?.y).toBe(0);
    // The sidebar still opens a pane, and its button under the clock brings it back.
    if (collapse) await ui.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    const terminalRow = ui.locator(".mobile-sidebar [data-sidebar-pane]");
    await terminalRow.click();
    await expect(terminalRow).toHaveAttribute("aria-current", "true");
    await page.screenshot({ path: test.info().outputPath("duo-no-bar.png") });
  });

test("choosing the project in the sidebar from Tasks returns to the tab it was on", async ({
  page,
}) => {
  const ui = await openDuo(page, duo.unfoldedLandscape);
  const sidebar = ui.locator(".mobile-sidebar");
  const terminalRow = sidebar.locator("[data-sidebar-pane]");
  await terminalRow.click();
  await expect(terminalRow).toHaveAttribute("aria-current", "true");
  await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(ui.locator(".mobile-pane-column")).toHaveCount(0);
  await sidebar.locator("[data-workspace-row] > button").first().click();
  await expect(terminalRow).toHaveAttribute("aria-current", "true");
});

// A relaunch resumes the last chat even when a terminal was the last tab opened. Nothing is picked
// by that, so a page opened over the chat must not hand the project back to the terminal.
test("choosing the project from Tasks returns to the chat a relaunch resumed", async ({ page }) => {
  let ui = await openDuo(page, duo.unfoldedPortrait);
  // Upright the sidebar lists the tabs: the split tab's chat, and the terminal beside it.
  const chatRow = () => ui.locator(".mobile-sidebar [data-sidebar-session]");
  const terminalRow = () => ui.locator(".mobile-sidebar [data-sidebar-pane]");
  const pane = () => ui.locator(".mobile-pane-column");
  const stored = () =>
    page.evaluate(() => localStorage.getItem("concors.mobile.last-target.v1") ?? "");
  // Visit the chat, then leave on the terminal: the chat is bookmarked, the terminal is last.
  await terminalRow().click();
  await expect.poll(stored).toContain("paneId");
  await chatRow().click();
  await expect.poll(stored).toContain("sessionId");
  const chat = await stored();
  await terminalRow().click();
  await expect(pane()).toHaveAttribute("data-pane-profile", "shell");
  await expect.poll(stored).not.toBe(chat);

  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo" }).click();
  ui = page.frameLocator('iframe[title="Concors project"]');
  await expect(pane()).toHaveAttribute("data-pane-profile", "chat");

  const sidebar = ui.locator(".mobile-sidebar");
  await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(pane()).toHaveCount(0);
  await sidebar.locator("[data-workspace-row] > button").first().click();
  await expect(pane()).toHaveAttribute("data-pane-profile", "chat");
});

test("a tab picked upright is the one on screen when an unfolded iPhone Duo turns on its side", async ({
  page,
}) => {
  const ui = await openDuo(page, duo.unfoldedPortrait, duo.unfoldedLandscape);
  for (let added = 0; added < 3; added += 1) {
    await ui.getByRole("button", { name: "More", exact: true }).click();
    await ui.getByRole("menuitem", { name: "New tab", exact: true }).click();
    await ui
      .getByRole("dialog", { name: "New tab", exact: true })
      .getByRole("button", { name: "New chat", exact: true })
      .click();
    await expect(ui.getByRole("dialog", { name: "New tab", exact: true })).toHaveCount(0);
  }
  const rows = ui.locator(".mobile-sidebar [data-sidebar-row]").filter({ visible: true });
  const picked = rows.nth((await rows.count()) - 2);
  await picked.click();
  const key = await picked.getAttribute("data-sidebar-row");
  // On its side there is no bar and no tabs: the sidebar still marks the picked row, which is on
  // screen.
  await page.setViewportSize(duo.unfoldedLandscape);
  await expect(ui.locator(".mobile-header [data-pane-choice]").first()).toBeHidden();
  await expect(ui.locator(".mobile-pane-column").first()).toBeVisible();
  await expect(picked).toHaveAttribute("data-sidebar-row", key ?? "");
});

test("the open sidebar of an upright unfolded iPhone Duo lists a split tab's terminal", async ({
  page,
}) => {
  const ui = await openDuo(page, duo.unfoldedPortrait);
  // The header shows no tabs beside the open sidebar, so the row is the way to the terminal.
  await expect(ui.locator(".mobile-header .mobile-tab-strip [data-active-tab]")).toBeHidden();
  const pane = ui.locator(".mobile-pane-column").filter({ visible: true });
  await expect(pane).toHaveAttribute("data-pane-profile", "chat");
  const sidebar = ui.locator(".mobile-sidebar");
  // Mobile starts with the split expanded. Exercise both directions before
  // navigating, so a collapsed default cannot slip back in unnoticed.
  const collapse = sidebar.getByRole("button", { name: "Collapse sessions in Mobile launch" });
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await collapse.click();
  await expect(sidebar.locator("[data-sidebar-pane]")).toHaveCount(0);
  await sidebar.getByRole("button", { name: "Expand sessions in Mobile launch" }).click();
  const terminal = sidebar.locator("[data-sidebar-pane]");
  const chat = sidebar.locator("[data-sidebar-session]");
  // No tab bar says which pane is on screen, so the list marks it.
  await expect(chat).toHaveAttribute("aria-current", "true");
  await expect(terminal).not.toHaveAttribute("aria-current");
  await expect(terminal.locator("svg")).toBeVisible();
  await terminal.click();
  await expect(pane).toHaveAttribute("data-pane-profile", "shell");
  await expect(terminal).toHaveAttribute("aria-current", "true");
  await expect(chat).not.toHaveAttribute("aria-current");
  // The sidebar stays, and its chat's row brings the chat back.
  await chat.click();
  await expect(pane).toHaveAttribute("data-pane-profile", "chat");
});

test("a folded iPhone Duo on its side has no bar over the chat and picks its panes in the sidebar", async ({
  page,
}) => {
  const pose = duo.foldedLandscape;
  const ui = await openDuo(page, pose);
  const column = pose.width - pose.safe.right;
  await expect(ui.locator(".mobile-header [data-pane-choice]").first()).toBeHidden();
  expect((await ui.locator(".mobile-header").boundingBox())?.height).toBe(0);
  // The project's buttons stand under the clock, clear of the chat and the composer. Files,
  // changes and message navigation are behind "…", as upright: the screen is too short for a
  // button over the chat's top.
  for (const folded of ["#mobile-files-toggle", '.mobile-header [aria-label="Changes"]'])
    await expect(ui.locator(folded).first()).toBeHidden();
  await expect(ui.locator(".mobile-pane .message-list-trigger").first()).toBeHidden();
  let foot = 160;
  for (const selector of ["#mobile-sidebar-toggle", ".mobile-header .mobile-strip-more"]) {
    const button = await ui.locator(selector).first().boundingBox();
    if (!button) throw new Error(`Missing ${selector}`);
    expect(button.x).toBeGreaterThanOrEqual(column);
    expect(button.y).toBeGreaterThanOrEqual(foot);
    expect(button.y + button.height).toBeLessThanOrEqual(pose.height - pose.safe.bottom);
    foot = button.y + button.height;
  }
  await ui.locator("#mobile-sidebar-toggle").click();
  const sidebar = ui.locator(".mobile-sidebar");
  await expect(sidebar.locator("[data-sidebar-session]")).toHaveAttribute("aria-current", "true");
  await sidebar.locator("[data-sidebar-pane]").click();
  await expect(ui.locator(".mobile-pane-column").filter({ visible: true })).toHaveAttribute(
    "data-pane-profile",
    "shell",
  );
});

/** Where a chat's first row and its message button are, with the chat at its start. */
async function chatStart(ui: ReturnType<Page["frameLocator"]>) {
  const timeline = ui
    .locator('.mobile-pane [aria-label="Chat timeline"]')
    .filter({ visible: true })
    .first();
  await expect(timeline.locator("[data-message-id]").first()).toBeVisible();
  return timeline.evaluate((list) => {
    list.scrollTop = 0;
    const box = (element: Element | null | undefined) => {
      const rect = element?.getBoundingClientRect();
      return rect?.width ? rect : null;
    };
    const row = list.querySelector("[data-message-id]");
    const first = box(row?.querySelector(".mobile-user-bubble") ?? row);
    const button = box(
      list.closest(".chat-timeline-shell")?.querySelector(".message-list-trigger"),
    );
    const header = box(
      document.querySelector(".mobile-header :is(.mobile-header-actions, .mobile-icon)"),
    );
    if (!first || !header) throw new Error("Missing the chat's first row or the header");
    return {
      gap: Math.round(first.top - header.bottom),
      covered:
        !!button &&
        first.right > button.left &&
        first.left < button.right &&
        first.bottom > button.top &&
        first.top < button.bottom,
    };
  });
}

for (const [name, pose] of [["upright", duo.unfoldedPortrait]] as const)
  test(`a chat on an unfolded iPhone Duo ${name} starts close under the header`, async ({
    page,
  }) => {
    const ui = await openDuo(page, pose);
    // 16px under the header, whose buttons end 12px above its edge; the message button, where a
    // pane is narrow enough to have one, is beside the first row and not over it.
    await expect.poll(() => chatStart(ui)).toEqual({ gap: 28, covered: false });
    // With the sidebar open the pane is narrow, and its message button would stand under the row,
    // over the messages scrolling beside it: Messages is a row behind "…" instead.
    const trigger = ui.locator(".mobile-pane .message-list-trigger");
    await expect(trigger).toBeHidden();
    const more = ui.locator(".mobile-header [data-more-trigger]");
    await more.click();
    await ui.getByRole("menuitem", { name: "Messages", exact: true }).click();
    await expect(ui.getByRole("dialog", { name: "Your messages" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(more).toBeFocused();
    await ui.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await expect(ui.locator(".mobile-sidebar")).toHaveAttribute("aria-hidden", "true");
    await expect.poll(() => chatStart(ui)).toEqual({ gap: 28, covered: false });
    // Scrolled up, the chat runs behind the row to the screen's edge and only dims on the way, so
    // what it passes behind stands on glass: the tab's name and "…".
    expect(
      await ui.locator(".mobile-pane .chat-timeline-shell .ds-edge-fade").evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.getPropertyValue("--edge-inset-start"),
          style.getPropertyValue("--edge-start"),
        ];
      }),
    ).toEqual([`${-pose.safe.top}px`, `${2 * pose.safe.top}px`]);
    for (const control of [
      ui.locator(".mobile-header [data-tab-title]"),
      ui.locator('.mobile-header .mobile-tab-strip-new[aria-label="More"]'),
    ])
      await expect(control).toHaveClass(/mobile-glass/);
  });

for (const [name, pose] of [
  ["a folded", duo.foldedLandscape],
  ["an unfolded", duo.unfoldedLandscape],
] as const)
  test(`a chat on ${name} iPhone Duo on its side starts at the top edge beside the message button`, async ({
    page,
  }) => {
    const ui = await openDuo(page, pose);
    const timeline = ui.locator('.mobile-pane [aria-label="Chat timeline"]');
    await expect(timeline.locator("[data-message-id]").first()).toBeVisible();
    const start = await timeline.evaluate((list) => {
      list.scrollTop = 0;
      const row = list.querySelector("[data-message-id]");
      const first = (row?.querySelector(".mobile-user-bubble") ?? row)?.getBoundingClientRect();
      const button = list
        .closest(".chat-timeline-shell")
        ?.querySelector(".message-list-trigger")
        ?.getBoundingClientRect();
      if (!first || !button) throw new Error("Missing the chat's first row or its message button");
      return {
        top: Math.round(first.top),
        button: button.height ? Math.round(button.top) : null,
        clear: !button.height || first.top >= button.bottom || first.right <= button.left,
      };
    });
    // No bar: the message button keeps the pane's gap from the top edge, and the first row is under
    // it or, where the pane has room, beside it. Folded, message navigation is behind "…" and
    // nothing stands over the chat.
    expect(start.button).toBe(pose === duo.foldedLandscape ? null : 12);
    expect(start.top).toBeLessThan(108);
    expect(start.clear).toBe(true);
    // Folded, the buttons are under the clock, so nothing fades or blurs the chat's top as it
    // scrolls. Unfolded, the message button stands over a narrow pane's top: the chat is gone from
    // its foot up (12 + 44), with the fade's 8px under that and no blur.
    const fade = ui.locator(".mobile-pane .chat-timeline-shell .ds-edge-fade").first();
    expect(
      await fade.evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.getPropertyValue("--edge-inset-start"),
          style.getPropertyValue("--edge-start"),
        ];
      }),
    ).toEqual(pose === duo.foldedLandscape ? ["0px", "0px"] : ["56px", "8px"]);
    await expect(fade.locator('> [data-edge-blur="start"]')).toBeHidden();
    // Under the reply box is the home indicator's 21pt and the footer's 4, not the upright 34 and 12.
    const under = await ui
      .locator(".mobile-pane form")
      .last()
      .evaluate((form) => Math.round(window.innerHeight - form.getBoundingClientRect().bottom));
    expect(under).toBe(25);
  });

test("a phone has no bar over its chat: one row of buttons, and the chat starts at its foot", async ({
  page,
}) => {
  const phone = { width: 390, height: 844, safe: { top: 59, bottom: 34, left: 0, right: 0 } };
  const ui = await openDuo(page, phone);
  // The project and its tabs are the sidebar's: the header shows neither.
  await expect(ui.locator(".mobile-header .mobile-picker")).toHaveCount(0);
  await expect(ui.locator(".mobile-header .tab-strip")).toBeHidden();
  // Sidebar at the start, then message navigation, changes and files at the end, level under the
  // status bar and a fingertip each.
  const row = await Promise.all(
    [
      "#mobile-sidebar-toggle",
      ".mobile-pane .message-list-trigger",
      '.mobile-header .mobile-tab-strip-new[aria-label="Changes"]',
      "#mobile-files-toggle",
    ].map((selector) => ui.locator(selector).boundingBox()),
  );
  let end = 0;
  for (const button of row) {
    if (!button) throw new Error("Missing button");
    expect(button).toMatchObject({ y: phone.safe.top + 12, width: 44, height: 44 });
    expect(button.x).toBeGreaterThanOrEqual(end);
    end = button.x + button.width;
  }
  expect(end).toBeLessThanOrEqual(phone.width - 12);
  // The chat starts at the row's foot, and scrolled up it runs behind the buttons to the screen's
  // edge: only the upper half of the fade's curve is on screen, so it dims on the way up.
  const timeline = ui.locator('.mobile-pane [aria-label="Chat timeline"]');
  expect(await timeline.evaluate((list) => parseFloat(getComputedStyle(list).paddingTop))).toBe(
    phone.safe.top + 68,
  );
  const fade = ui.locator(".mobile-pane .chat-timeline-shell .ds-edge-fade");
  expect(
    await fade.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.getPropertyValue("--edge-inset-start"), style.getPropertyValue("--edge-start")];
    }),
  ).toEqual([`${-(phone.safe.top + 68)}px`, `${2 * (phone.safe.top + 68)}px`]);
  // Under the reply box is the home indicator's 34pt and the footer's 4.
  const under = await ui
    .locator(".mobile-pane form")
    .last()
    .evaluate((form) => Math.round(window.innerHeight - form.getBoundingClientRect().bottom));
  expect(under).toBe(38);
  // The sidebar picks the tab's chat and terminal, and its row menus hold what the tabs' did.
  await ui.locator("#mobile-sidebar-toggle").click();
  const sidebar = ui.locator(".mobile-sidebar");
  await expect(sidebar.locator("[data-sidebar-session]")).toHaveAttribute("aria-current", "true");
  const terminal = sidebar.locator("[data-sidebar-pane]");
  await terminal
    .locator("xpath=..")
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await expect(ui.getByRole("menuitem", { name: "Close tab", exact: true })).toBeVisible();
  await ui.getByRole("menu").press("Escape");
  await terminal.click();
  await expect(sidebar).toHaveAttribute("aria-hidden", "true");
  await expect(ui.getByLabel("Terminal output", { exact: true })).toBeVisible();
});

for (const [name, pose] of [
  ["a phone", { width: 390, height: 844, safe: { top: 0, bottom: 0, left: 0, right: 0 } }],
  ["an unfolded iPhone Duo upright", duo.unfoldedPortrait],
  ["an unfolded iPhone Duo on its side", duo.unfoldedLandscape],
] as const)
  test(`a chat on ${name} has no rail of message ticks, only the message button`, async ({
    page,
  }) => {
    const ui = await openDuo(page, pose);
    const collapse = ui.getByRole("button", { name: "Collapse sidebar", exact: true });
    // The widest the chat gets: wider than the 640px where a desktop's rail appears, upright.
    if (await collapse.isVisible()) await collapse.click();
    const shell = ui.locator(".mobile-pane .chat-timeline-shell").filter({ visible: true }).first();
    await expect(shell.locator("[data-message-id]").first()).toBeVisible();
    // The rail is hidden by itself with one message to list, so ask what it would be with more.
    expect(
      await shell.locator(".message-rail").evaluate((rail: HTMLElement) => {
        rail.hidden = false;
        return getComputedStyle(rail).display;
      }),
    ).toBe("none");
    const button = shell.getByRole("button", { name: "Browse your messages", exact: true });
    const more = ui.locator(".mobile-header [data-more-trigger]");
    if (!(await more.isVisible())) {
      await expect(button).toBeVisible();
      return;
    }
    // Upright, the row keeps "…" with the sidebar collapsed too, and Messages is a row behind it.
    await expect(button).toBeHidden();
    await more.click();
    await ui.getByRole("menuitem", { name: "Messages", exact: true }).click();
    await expect(ui.getByRole("dialog", { name: "Your messages" })).toBeVisible();
  });

for (const [name, pose] of [
  ["on its side", duo.unfoldedLandscape],
  ["upright", duo.unfoldedPortrait],
] as const)
  test(`the sidebar of an unfolded iPhone Duo ${name} collapses and comes back`, async ({
    page,
  }) => {
    const ui = await openDuo(page, pose);
    const sidebar = ui.locator(".mobile-sidebar");
    const workspace = ui.locator(".mobile-workspace");
    await ui.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    // Collapsed, the chat has the whole screen and the sidebar is not a drawer over it.
    await expect(sidebar).toHaveAttribute("aria-hidden", "true");
    await expect(ui.locator(".mobile-scrim")).toHaveCount(0);
    await expect.poll(async () => (await workspace.boundingBox())?.x).toBe(0);
    expect((await workspace.boundingBox())?.width).toBe(pose.width);
    const composer = await ui.locator(".mobile-pane form").last().boundingBox();
    if (!composer) throw new Error("Missing composer");
    expect(composer.x + composer.width).toBeLessThanOrEqual(pose.width - pose.safe.right);
    await page.screenshot({ path: test.info().outputPath("duo-collapsed.png") });
    await ui.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    await expect(sidebar).toHaveAttribute("aria-hidden", "false");
    expect(await workspace.boundingBox()).toMatchObject({ x: 256 });
    await expect(ui.locator(".mobile-scrim")).toHaveCount(0);
  });

test("a chat read above its end stays on that message when the sidebar closes and opens", async ({
  page,
}) => {
  const ui = await openDuo(page, duo.unfoldedPortrait);
  const timeline = ui
    .locator('.mobile-pane [aria-label="Chat timeline"]')
    .filter({ visible: true })
    .first();
  await expect(timeline.locator("[data-message-id]").first()).toBeVisible();
  // The first message on screen, and how far down the chat it stands.
  const reading = () =>
    timeline.evaluate((list) => {
      const top = list.getBoundingClientRect().top;
      const row = [...list.querySelectorAll<HTMLElement>("[data-message-id]")].find(
        (item) => item.getBoundingClientRect().bottom > top,
      );
      if (!row) throw new Error("Missing message");
      return { id: row.dataset.messageId, top: Math.round(row.getBoundingClientRect().top - top) };
    });
  const fromEnd = () =>
    timeline.evaluate((list) => list.scrollHeight - list.clientHeight - list.scrollTop);
  const sidebar = ui.locator(".mobile-sidebar");
  const toggle = async (name: string, hidden: boolean) => {
    // A tap, as on the device: the finger lifting off the button is not the chat being scrolled.
    await ui.getByRole("button", { name, exact: true }).evaluate((button: HTMLElement) => {
      window.dispatchEvent(new Event("touchend"));
      button.click();
    });
    if (hidden) await expect(sidebar).toHaveAttribute("aria-hidden", "true");
    else await expect(sidebar).not.toHaveAttribute("aria-hidden", "true");
  };
  const scrollUp = async (distance: number) => {
    await timeline.hover();
    await page.mouse.wheel(0, -distance);
    await expect(ui.getByRole("button", { name: "Latest", exact: true })).toBeVisible();
    // Let the wheel's scroll finish being the reader's own.
    await page.waitForTimeout(600);
  };

  // Just above the end, the wider and shorter chat ends before that message can stand where it
  // did. It shows its end, and comes back to the message when the sidebar does.
  await scrollUp(50);
  const near = await reading();
  expect(await fromEnd()).toBeGreaterThan(2);
  await toggle("Collapse sidebar", true);
  await expect.poll(fromEnd).toBeLessThan(8);
  await toggle("Expand sidebar", false);
  await expect.poll(reading).toEqual(near);

  // Further up, the pane widens and every row above rewraps: the same distance down is another
  // message, or past the end.
  await scrollUp(100);
  const before = await reading();
  await toggle("Collapse sidebar", true);
  await expect.poll(reading).toEqual(before);
  await toggle("Expand sidebar", false);
  await expect.poll(reading).toEqual(before);
});

test("a long reply read partway down stays on that line when the sidebar closes and opens", async ({
  page,
}) => {
  const ui = await openDuo(
    page,
    duo.unfoldedPortrait,
    undefined,
    `/?view=workspaces&${LONG_REPLY_FLAG}`,
  );
  const timeline = ui
    .locator('.mobile-pane [aria-label="Chat timeline"]')
    .filter({ visible: true })
    .first();
  const reply = timeline.locator(`[data-message-id="${longReplyId}"]`);
  await expect(reply).toBeVisible();
  await timeline.hover();
  await page.mouse.wheel(0, -900);
  await expect(ui.getByRole("button", { name: "Latest", exact: true })).toBeVisible();
  await page.waitForTimeout(600);
  // The numbered paragraph at the top of the chat, and how far down the chat it stands.
  const reading = () =>
    timeline.evaluate((list, id) => {
      const top = list.getBoundingClientRect().top;
      const lines = [...list.querySelectorAll<HTMLElement>(`[data-message-id="${id}"] li`)];
      const line = lines.findIndex((item) => item.getBoundingClientRect().bottom > top);
      const item = lines[line];
      if (!item) throw new Error("Missing line");
      return { line, top: item.getBoundingClientRect().top - top };
    }, longReplyId);
  const height = async () => (await reply.boundingBox())?.height ?? 0;
  const sidebar = ui.locator(".mobile-sidebar");
  const before = await reading();
  const narrow = await height();
  // The reply starts above the screen: its top alone says nothing about the line on screen.
  expect(await reply.evaluate((row) => row.getBoundingClientRect().top)).toBeLessThan(-200);

  await ui.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await expect(sidebar).toHaveAttribute("aria-hidden", "true");
  await expect.poll(height).toBeLessThan(narrow - 200);
  // Within a line of text of where it was: the paragraphs above it wrap to other line counts.
  await expect.poll(async () => (await reading()).line).toBe(before.line);
  expect(Math.abs((await reading()).top - before.top)).toBeLessThan(40);

  await ui.getByRole("button", { name: "Expand sidebar", exact: true }).click();
  await expect(sidebar).not.toHaveAttribute("aria-hidden", "true");
  await expect.poll(height).toBe(narrow);
  await expect.poll(async () => (await reading()).line).toBe(before.line);
  expect(Math.abs((await reading()).top - before.top)).toBeLessThan(40);
});

test("a drawer opened folded does not cover the chat of a collapsed sidebar unfolded", async ({
  page,
}) => {
  const ui = await openDuo(page, duo.unfoldedLandscape);
  await ui.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await page.setViewportSize({ width: 466, height: 678 });
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await expect(ui.locator(".mobile-scrim")).toHaveCount(1);
  await page.setViewportSize({ width: 951, height: 669 });
  await expect(ui.locator(".mobile-scrim")).toHaveCount(0);
  await expect(ui.locator(".mobile-sidebar")).toHaveAttribute("aria-hidden", "true");
  await expect(ui.getByRole("button", { name: "Expand sidebar", exact: true })).toBeVisible();
});

test("a folded iPhone Duo on its side stays one pane", async ({ page }) => {
  const ui = await openDuo(page, duo.foldedLandscape);
  await expect(ui.locator(".mobile-sidebar")).toHaveAttribute("aria-hidden", "true");
  expect(await ui.locator(".mobile-workspace").boundingBox()).toMatchObject({ x: 0, width: 678 });
  await expect(ui.locator(".mobile-pane-column")).toHaveCount(1);
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await expect(ui.locator(".mobile-scrim")).toBeVisible();
});

for (const [name, pose] of [
  ["a folded", duo.foldedLandscape],
  ["an unfolded", duo.unfoldedLandscape],
] as const)
  test(`a sheet on ${name} iPhone Duo keeps Close clear of the side strip`, async ({ page }) => {
    const ui = await openDuo(page, pose);
    // There is no bar and so no "+": New tab is in the project's menu in the sidebar.
    if (pose === duo.foldedLandscape) await ui.locator("#mobile-sidebar-toggle").click();
    await ui
      .locator(".mobile-sidebar [data-workspace-row]")
      .first()
      .getByRole("button")
      .last()
      .click();
    await ui.getByRole("menuitem", { name: "New tab", exact: true }).click();
    const sheet = ui.getByRole("dialog");
    const close = await sheet.getByRole("button", { name: "Close", exact: true }).boundingBox();
    const box = await sheet.boundingBox();
    if (!close || !box) throw new Error("Missing sheet");
    const edge = Math.min(box.x + box.width, pose.width - pose.safe.right);
    expect(close.x + close.width).toBeLessThanOrEqual(edge);
    // A centered sheet that stops short of the strip does not pad for it.
    expect(close.x + close.width).toBeGreaterThanOrEqual(edge - 12);
    // The bar's "+" is not drawn to take focus back, so the button for the sidebar does.
    if (pose === duo.foldedLandscape) {
      await sheet.getByRole("button", { name: "Close", exact: true }).click();
      await expect(ui.locator("#mobile-sidebar-toggle")).toBeFocused();
    }
  });

test("turning a folded iPhone Duo on its side keeps one pane", async ({ page }) => {
  const ui = await openDuo(page, { ...duo.foldedLandscape, width: 466, height: 678 });
  // The turn passes through a size it does not keep, wide and still tall.
  await page.setViewportSize({ width: 678, height: 678 });
  await expect(ui.locator(".mobile-sidebar")).toHaveAttribute("aria-hidden", "false");
  // Hold the intermediate frame beyond the keyboard settling window.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 350)));
  await page.setViewportSize({ width: 678, height: 466 });
  await expect(ui.locator(".mobile-sidebar")).toHaveAttribute("aria-hidden", "true");
  await expect(ui.locator("#mobile-sidebar-toggle")).toBeVisible();
});

test("the keyboard does not fold an unfolded iPhone Duo's panes away", async ({ page }) => {
  const ui = await openDuo(page, duo.unfoldedLandscape);
  await page.setViewportSize({ width: 951, height: 369 });
  await expect(ui.locator(".mobile-sidebar")).toHaveAttribute("aria-hidden", "false");
  await expect(ui.locator("#mobile-sidebar-toggle")).toHaveAccessibleName("Collapse sidebar");
});

for (const [name, pose] of [
  ["on its side", duo.unfoldedLandscape],
  ["upright", duo.unfoldedPortrait],
] as const) {
  test(`swipes collapse and expand the docked sidebar of an unfolded iPhone Duo ${name}`, async ({
    page,
  }) => {
    const ui = await openDuo(page, pose);
    const frame = await page.locator('iframe[title="Concors project"]').boundingBox();
    if (!frame) throw new Error("Missing project frame");
    const client = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
      client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: frame.x + x, y: frame.y + y }],
      });
    // Commit by distance even on a slow runner. A shorter gesture depends on velocity
    // and could pass the sidebar check without exercising the guard.
    const distance = Math.floor(pose.width / 4) + 4;
    const swipe = async (from: number, direction: 1 | -1, y = 500) => {
      await touch("touchStart", from, y);
      for (const x of [40, 100, 160, distance]) await touch("touchMove", from + direction * x, y);
      await touch("touchEnd", from + direction * distance, y);
    };
    const shell = ui.locator(".mobile-shell");
    const toggle = ui.locator("#mobile-sidebar-toggle");
    const sidebar = await ui.locator(".mobile-sidebar").boundingBox();
    if (!sidebar) throw new Error("Missing sidebar");
    // Across the sidebar's own rows it closes, and Files stays shut.
    // A swipe taken back leaves the chat as wide as it was, so nothing in it reflows.
    await touch("touchStart", sidebar.width + 60, 500);
    await touch("touchMove", sidebar.width + 24, 500);
    expect((await ui.getByTestId("mobile-workspace").boundingBox())?.width).toBe(
      pose.width - sidebar.width,
    );
    await touch("touchEnd", sidebar.width + 24, 500);
    await expect(shell).toHaveAttribute("data-sidebar-docked", "true");
    await swipe(sidebar.width - 6, -1);
    await expect(shell).toHaveAttribute("data-sidebar-docked", "false");
    await expect(shell).toHaveAttribute("data-files-open", "false");
    await expect(toggle).toHaveAccessibleName("Expand sidebar");
    await expect
      .poll(async () => (await ui.getByTestId("mobile-workspace").boundingBox())?.x)
      .toBe(frame.x);
    // Across its messages: the question on the composer has buttons, which keep a touch to themselves.
    const across = async (direction: 1 | -1) => {
      const chat = await ui.locator(".chat-scroll").first().boundingBox();
      if (!chat) throw new Error("Missing chat");
      await swipe(
        chat.x - frame.x + (direction === 1 ? 32 : chat.width - 32),
        direction,
        chat.y - frame.y + chat.height - 48,
      );
    };
    await across(1);
    await expect(shell).toHaveAttribute("data-sidebar-docked", "true");
    await expect(toggle).toHaveAccessibleName("Collapse sidebar");
    // Settled, the chat stands beside the sidebar again rather than over it.
    await expect
      .poll(async () => (await ui.getByTestId("mobile-workspace").boundingBox())?.width)
      .toBe(pose.width - sidebar.width);
    // The panels are one strip: left across the chat closes the sidebar first, then opens Files.
    await across(-1);
    await expect(shell).toHaveAttribute("data-sidebar-docked", "false");
    await expect(shell).toHaveAttribute("data-files-open", "false");
    await across(-1);
    await expect(shell).toHaveAttribute("data-files-open", "true");
  });
}
