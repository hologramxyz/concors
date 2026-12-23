import { expect, test, type Page } from "@playwright/test";

// The app runs on iPad, so the workspace must use a landscape screen without stretching
// phone-shaped pieces across it: the chat keeps its readable column and sheets stay centered.
test.use({ viewport: { width: 1180, height: 820 } });

async function openDemoProject(page: Page) {
  await page.goto("/?view=workspaces");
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
  // The sidebar stays beside the chat, so the column is centered in what is left of the screen.
  const sidebar = await ui.locator(".mobile-sidebar").boundingBox();
  expect(sidebar).toMatchObject({ x: 0, width: 256, height: 820 });
  expect(Math.abs(composer.x + composer.width / 2 - (256 + 1180) / 2)).toBeLessThanOrEqual(1);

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
  await ui.locator(".mobile-header .mobile-picker").click();
  await expect
    .poll(async () => (await ui.locator("[data-mobile-drawer]").boundingBox())?.width)
    .toBe(390);
});

// iPhone Duo window sizes and safe areas, in points.
const duo = {
  unfoldedLandscape: { width: 951, height: 669, safe: { top: 0, bottom: 34, left: 0, right: 84 } },
  unfoldedPortrait: { width: 669, height: 951, safe: { top: 82, bottom: 34, left: 0, right: 0 } },
  foldedLandscape: { width: 678, height: 466, safe: { top: 0, bottom: 34, left: 0, right: 84 } },
};

async function openDuo(page: Page, pose: (typeof duo)[keyof typeof duo]) {
  await page.setViewportSize({ width: pose.width, height: pose.height });
  await page.addInitScript((safeArea) => {
    window.addEventListener("message", (event) => {
      const message = event.data?.concorsMobile;
      if (window.parent !== window && message?.type === "state") message.state.safeArea = safeArea;
    });
  }, pose.safe);
  const ui = await openDemoProject(page);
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
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  await expect(ui.locator(".mobile-scrim")).toBeVisible();
});

for (const [name, pose] of [
  ["a folded", duo.foldedLandscape],
  ["an unfolded", duo.unfoldedLandscape],
] as const)
  test(`a sheet on ${name} iPhone Duo keeps Close clear of the side strip`, async ({ page }) => {
    const ui = await openDuo(page, pose);
    await ui.getByRole("button", { name: "New tab", exact: true }).click();
    const sheet = ui.getByRole("dialog");
    const close = await sheet.getByRole("button", { name: "Close", exact: true }).boundingBox();
    const box = await sheet.boundingBox();
    if (!close || !box) throw new Error("Missing sheet");
    const edge = Math.min(box.x + box.width, pose.width - pose.safe.right);
    expect(close.x + close.width).toBeLessThanOrEqual(edge);
    // A centered sheet that stops short of the strip does not pad for it.
    expect(close.x + close.width).toBeGreaterThanOrEqual(edge - 12);
  });

test("turning a folded iPhone Duo on its side keeps one pane", async ({ page }) => {
  const ui = await openDuo(page, { ...duo.foldedLandscape, width: 466, height: 678 });
  // The turn passes through a size it does not keep, wide and still tall.
  await page.setViewportSize({ width: 678, height: 678 });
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

test("a swipe across the docked sidebar does not open Files", async ({ page }) => {
  const ui = await openDuo(page, duo.unfoldedLandscape);
  const frame = await page.locator('iframe[title="Concors project"]').boundingBox();
  if (!frame) throw new Error("Missing project frame");
  const client = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number) =>
    client.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x: frame.x + x, y: frame.y + 500 }],
    });
  const swipeLeft = async (from: number) => {
    await touch("touchStart", from);
    for (const x of [40, 100, 160, 200]) await touch("touchMove", from - x);
    await touch("touchEnd", from - 200);
  };
  await swipeLeft(220);
  await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-files-open", "false");
  // The same swipe across the chat still opens it.
  await swipeLeft(700);
  await expect(ui.locator(".mobile-shell")).toHaveAttribute("data-files-open", "true");
});
