import type { MobileRendererMessage, MobileHostMessage } from "@concors/client-core";
import {
  DaemonConnection,
  describeDaemonEndpoint,
} from "../../../packages/daemon-client/src/index.ts";
import { test, expect } from "./fixtures";
import { mobileDesktopSocket } from "../../../e2e/support/mobile-direct-ports.cjs";
import { seedSupervisorWorkspaces } from "../../../e2e/support/supervisor-fixture.ts";

test("mobile Supervisor uses the shared chat and composer through the native relay", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
  const ui = page.frameLocator('iframe[title="Concors workspace"]');
  // The phone opens on Overview, first in its sidebar.
  await expect(ui.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await ui.getByRole("button", { name: "Open sidebar", exact: true }).click();
  const sidebar = ui.getByRole("navigation", { name: "Primary" });
  await expect(sidebar.getByRole("button").first()).toHaveAccessibleName(/^Overview/);
  // The Supervisor has no row: its round button floats over Overview, above the safe area, and
  // opens it as a sheet.
  await expect(sidebar.getByRole("button", { name: "Supervisor", exact: true })).toHaveCount(0);
  await sidebar.getByRole("button", { name: /^Overview/ }).click();
  const button = ui.locator("[data-supervisor-button]");
  const round = await button.boundingBox();
  expect(round && round.width).toBeGreaterThanOrEqual(44);
  expect(round && round.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: test.info().outputPath("overview-mobile.png") });
  await button.click();
  await expect(ui.getByTestId("supervisor-page")).toBeVisible();
  const title = ui.getByRole("heading", { name: "Supervisor" });
  await expect(title).toBeVisible();
  // On top of the sheet, not under it. The floating header lets touches through to what is under
  // it, so its title takes them for this one look.
  expect(
    await title.evaluate((h1) => {
      h1.style.pointerEvents = "auto";
      const box = h1.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      h1.style.pointerEvents = "";
      return !!hit && h1.contains(hit);
    }),
  ).toBe(true);
  const composer = ui.getByRole("textbox", { name: /Message / });
  await expect(composer).toBeVisible();
  await composer.fill("Find the chat about our mobile release");
  await ui.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(ui.getByRole("log")).toContainText("Hello from");
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await ui
        .getByTestId("supervisor-page")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: test.info().outputPath("supervisor-mobile.png") });
  // A sheet, it has no sidebar button: it closes back down to Overview, and opens again where it
  // was.
  await expect(ui.getByRole("button", { name: "Open sidebar" })).toHaveCount(0);
  await ui.getByRole("button", { name: "Close Supervisor", exact: true }).click();
  await expect(ui.getByRole("heading", { name: "Overview", exact: true })).toBeVisible();
  await ui.locator("[data-supervisor-button]").click();
  await expect(ui.getByRole("log")).toContainText("Find the chat about our mobile release");
  await expect(composer).toBeVisible();
});

test("phone Overview rows start every line where the chat's name does", async ({ page }) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces(mobileDesktopSocket, {
    delegate: false,
    work: true,
  });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "test", name: "phone overview rows", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // A finished turn that edited a file: Ready for review, with its count on its first line.
    await control.requestAgent(
      { kind: "send", sessionId: cleanup.notes, text: "Tidy the notes rich" },
      crypto.randomUUID(),
    );
    await expect
      .poll(() => control.agents.find((a) => a.id === cleanup.notes)?.status, { timeout: 30_000 })
      .not.toBe("working");
    await page.goto("/");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors workspace"]');
    const list = ui.locator("[data-overview-list]");
    await expect(list.getByRole("region", { name: "Needs you" })).toBeVisible();
    await expect(list.locator("[data-overview-files]").first()).toHaveText(/^\d+ files?$/);
    const rows = await list.locator('[data-overview-card="row"]').all();
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows) {
      const name = await row.locator("h3").boundingBox();
      const sentence = await row.locator("[data-overview-sentence]").boundingBox();
      expect(name && sentence && Math.abs(name.x - sentence.x)).toBeLessThan(1);
      // A Needs you row's answers and "Ask Supervisor" start there too, each easy to tap.
      if ((await row.getAttribute("data-overview-needs-row")) === null) continue;
      const buttons = await row.locator("[data-slot=button]").all();
      expect(buttons.length).toBeGreaterThan(1);
      const first = await buttons[0]?.boundingBox();
      expect(name && first && Math.abs(name.x - first.x)).toBeLessThan(1);
      for (const button of buttons)
        expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

// Chromium exercises the bridge contract; it does not emulate the SwiftUI keyboard.
test("Supervisor exposes its composer to the native mobile host", async ({ page }) => {
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      const message = event.data?.concorsMobile;
      if (window.parent !== window && message?.type === "state") {
        message.state.native = true;
        message.state.nativeChrome = true;
      } else if (window.parent === window && message?.type === "native-surfaces") {
        (window as Window & { supervisorSnapshot?: unknown }).supervisorSnapshot = message;
      }
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
  const ui = page.frameLocator('iframe[title="Concors workspace"]');
  const snapshot = () =>
    page.evaluate(
      () =>
        (
          window as Window & {
            supervisorSnapshot?: Extract<MobileRendererMessage, { type: "native-surfaces" }>;
          }
        ).supervisorSnapshot,
    );
  await expect
    .poll(async () =>
      (await snapshot())?.surfaces.some(
        (s) => s.content.kind === "button" && s.content.label === "Open sidebar",
      ),
    )
    .toBe(true);
  const menuState = await snapshot();
  const menu = menuState?.surfaces.find(
    (s) => s.content.kind === "button" && s.content.label === "Open sidebar",
  );
  const menuFrame = page.frames().find((f) => f !== page.mainFrame());
  if (!menuState || !menu || !menuFrame) throw new Error("Missing native sidebar button");
  await menuFrame.evaluate(
    (message) =>
      (
        window as Window & { concorsMobileReceive?(value: MobileHostMessage): void }
      ).concorsMobileReceive?.(message),
    {
      type: "native-event",
      scope: menuState.scope,
      connectionId: menuState.connectionId,
      surfaceId: menu.id,
      event: { kind: "press", control: "activate" },
    } satisfies MobileHostMessage,
  );
  // Overview, first in the sidebar, then the Supervisor's button floating over it.
  await ui
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /^Overview/ })
    .click();
  await ui.locator("[data-supervisor-button]").click();
  await expect
    .poll(async () =>
      (await snapshot())?.surfaces.some((s) => s.content.kind === "composer" && s.content.editable),
    )
    .toBe(true);
  const state = await snapshot();
  const composer = state?.surfaces.find((s) => s.content.kind === "composer");
  const frame = page.frames().find((f) => f !== page.mainFrame());
  if (!state || !composer || !frame) throw new Error("Missing Supervisor native composer");
  const text = "Find work across my projects";
  for (const event of [
    { kind: "text", text, sequence: 1 },
    { kind: "press", control: "send", text },
  ] as const) {
    await frame.evaluate(
      (message) =>
        (
          window as Window & {
            concorsMobileReceive?(value: MobileHostMessage): void;
          }
        ).concorsMobileReceive?.(message),
      {
        type: "native-event",
        scope: state.scope,
        connectionId: state.connectionId,
        surfaceId: composer.id,
        event,
      } satisfies MobileHostMessage,
    );
  }
  await expect(ui.getByRole("log")).toContainText(text);
});

test("the Supervisor's sheet keeps its messages button in its header and its updates compact", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // The Supervisor starts the chats, so its conversation holds its message and their updates.
  const cleanup = await seedSupervisorWorkspaces(mobileDesktopSocket, { work: true });
  try {
    await page.goto("/");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors workspace"]');
    await ui.locator("[data-supervisor-button]").click();
    const sheet = ui.locator("[data-supervisor-sheet]");
    await expect(sheet.locator("[data-notice]").nth(1)).toBeVisible();
    // "Your messages" is a round header button left of "…", as tall and wide as the header's
    // others, and nothing floats over the sheet's content.
    const button = ui.locator("[data-message-list-button]");
    await expect(button).toBeVisible();
    await expect(sheet.locator(".message-list-trigger")).toHaveCount(0);
    const own = await button.boundingBox();
    const close = await ui
      .getByRole("button", { name: "Close Supervisor", exact: true })
      .boundingBox();
    const more = await ui.getByRole("button", { name: "Supervisor actions" }).boundingBox();
    // The three header buttons are one round button, in one size.
    for (const other of [own, more]) {
      expect(other && close && [other.width, other.height]).toEqual(
        close && [close.width, close.height],
      );
      expect(other && close && Math.abs(other.y - close.y)).toBeLessThan(1);
    }
    expect(own && own.height).toBeGreaterThanOrEqual(44);
    expect(own && more && own.x + own.width).toBeLessThanOrEqual(more?.x ?? 0);
    // Nothing shows through the header: its band beside the title looks the same with the
    // conversation's start under it as with the empty room above that start.
    const timeline = sheet.locator('[aria-label="Chat timeline"]');
    const title = await ui.getByRole("heading", { name: "Supervisor" }).boundingBox();
    if (!title || !own || !close) throw new Error("Missing the sheet's header");
    const band = {
      x: title.x + title.width,
      y: close.y,
      width: own.x - (title.x + title.width),
      height: close.height,
    };
    const scrolled = async (top: boolean) => {
      // A wheel, as the person scrolls: the chat takes a script's scroll up back to its latest.
      const box = await timeline.boundingBox();
      if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, top ? -2000 : 2000);
      await expect
        .poll(() =>
          timeline.evaluate(
            (el, up) =>
              up
                ? el.scrollTop < 1
                : el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop < 1,
            top,
          ),
        )
        .toBe(true);
      return page.screenshot({ clip: band, animations: "disabled" });
    };
    const under = await scrolled(false);
    // The person's message sits under the header there.
    const message = await timeline.locator("[data-user-message]").first().boundingBox();
    expect(message && message.y).toBeLessThan(close.y + close.height);
    expect((await scrolled(true)).equals(under)).toBe(true);
    await scrolled(false);
    // Each update is one tap target at least 44pt tall, its second line 4px under its first.
    const notices = await sheet.locator("[data-notice]").all();
    expect(notices.length).toBeGreaterThan(1);
    for (const notice of notices) {
      const box = await notice.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
      const gap = await notice.evaluate((article) => {
        const [first, second] = article.children;
        if (!first || !second) return null;
        return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom;
      });
      if (gap === null) continue;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(4.5);
    }
    // The copy button keeps its own 44pt target; a waiting item's answers stay 44pt tall.
    const copy = await sheet.locator("[data-notice-copy] button").first().boundingBox();
    expect(copy && Math.min(copy.width, copy.height)).toBeGreaterThanOrEqual(44);
    for (const answer of await sheet.getByRole("button", { name: /^(Allow once|Decline)$/ }).all())
      expect((await answer.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    // The button opens the list, as the floating one did.
    await button.click();
    const list = ui.getByRole("dialog", { name: "Your messages" });
    await expect(list).toBeVisible();
    await expect(list.getByRole("button", { name: /Check the game/ })).toBeVisible();
    // The title and the list, with no line under the title.
    await expect(list).not.toContainText("Jump to a message");
    await expect(list).not.toHaveAttribute("aria-describedby", /./);
  } finally {
    await cleanup();
  }
});
