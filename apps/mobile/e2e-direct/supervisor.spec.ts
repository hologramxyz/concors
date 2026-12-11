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

test("phone Overview rows start every line where the chat's name does, under their header's label", async ({
  page,
}) => {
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
    await expect(list.locator("[data-overview-files]").first()).toHaveText(/^\d+ files? changed$/);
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
    // In every group, each row's mark sits under its header's mark and its words start under the
    // header's label.
    const groups = await list.evaluate((root) =>
      [...root.querySelectorAll("section")].map((section) => {
        const spans = [
          ...(section.querySelector("h2 button")?.querySelectorAll(":scope > span") ?? []),
        ];
        return {
          mark: spans[0]?.getBoundingClientRect().left ?? -1,
          label: spans[1]?.getBoundingClientRect().left ?? -1,
          rows: [...section.querySelectorAll('[data-overview-card="row"]')].map((row) => ({
            mark: row.querySelector("span[aria-hidden]")?.getBoundingClientRect().left ?? -2,
            words: row.querySelector("h3")?.getBoundingClientRect().left ?? -2,
          })),
        };
      }),
    );
    expect(groups.length).toBeGreaterThan(2);
    for (const group of groups)
      for (const row of group.rows) {
        expect(Math.abs(row.mark - group.mark)).toBeLessThan(1);
        expect(Math.abs(row.words - group.label)).toBeLessThan(1);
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
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(mobileDesktopSocket);
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "test", name: "phone updates", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    const run = async (operation: Parameters<typeof control.requestAgent>[0]) => {
      const sent = await control.requestAgent(operation, crypto.randomUUID());
      expect(sent.outcome.status).toBe("ok");
    };
    const tests = () => control.agents.find((a) => a.id === cleanup.tests);
    const notes = () => control.agents.find((a) => a.id === cleanup.notes);
    // Updates enough for a fold: a decline, a failure, a reply, then a new request.
    await expect.poll(() => tests()?.status).toBe("needs_input");
    await run({
      kind: "respond",
      sessionId: cleanup.tests,
      pendingId: tests()?.pending[0]?.id ?? "",
      decision: "decline",
    });
    await run({ kind: "send", sessionId: cleanup.notes, text: "fail now" });
    await expect.poll(() => notes()?.status).toBe("failed");
    await run({ kind: "send", sessionId: cleanup.notes, text: "long-reply 1" });
    await expect.poll(() => notes()?.status, { timeout: 15_000 }).not.toBe("working");
    await run({ kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" });
    await expect.poll(() => tests()?.status).toBe("needs_input");
    await page.goto("/");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors workspace"]');
    await ui.locator("[data-supervisor-button]").click();
    const sheet = ui.locator("[data-supervisor-sheet]");
    const timeline = sheet.locator('[aria-label="Chat timeline"]');
    // One Needs you message, a line per waiting item, Game QA's new request among them (lines
    // already answered or dismissed stay, crossed out, and are not counted).
    const needs = sheet.locator("[data-needs-you-message]:not([data-needs-you-done])");
    await expect(needs).toHaveCount(1, { timeout: 30_000 });
    const lines = needs.locator("[data-needs-you-line]:not([data-needs-you-outcome])");
    await expect(needs.locator("h3")).toHaveText(`Needs you${await lines.count()}`);
    const waiting = await lines.evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-needs-you-line")),
    );
    expect(new Set(waiting).size).toBe(waiting.length);
    await expect(lines.and(needs.locator(`[data-needs-you-line="${cleanup.tests}"]`))).toHaveText(
      /Game QA wants to run its tests$/,
    );
    // What finished is said in a sentence; no lone "finished" row beside one naming its chat.
    const sentences = sheet.locator("[data-supervisor-finished]");
    await expect(sentences.filter({ hasText: /^Release editor finished/ }).last()).toBeVisible({
      timeout: 20_000,
    });
    const covered = await sheet.evaluate((root) => {
      const said = [...root.querySelectorAll("[data-supervisor-finished]")].map(
        (sentence) => sentence.textContent ?? "",
      );
      return [...root.querySelectorAll("[data-lone-result] article[aria-label$=' finished']")]
        .map((row) => (row.getAttribute("aria-label") ?? "").replace(/ finished$/, ""))
        .filter((chat) => said.some((sentence) => sentence.includes(`${chat} finished`)));
    });
    expect(covered).toEqual([]);
    // The rest sit in one "N earlier results" fold, closed, which a tap opens and a second closes
    // (earlier ones are from before this conversation's latest answers).
    const fold = sheet.getByRole("article", { name: "Earlier results", exact: true }).last();
    const toggle = fold.locator(":scope > button");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveText(/^\d+ earlier results/);
    const held = Number((await toggle.innerText()).match(/^(\d+)/)?.[1]);
    expect(held).toBeGreaterThanOrEqual(2);
    const rows = fold.locator("[data-notice]");
    await expect(rows.first()).toBeHidden();
    // Scrolled as the person would: the chat takes a script's scroll back to its latest.
    const box = await timeline.boundingBox();
    if (!box) throw new Error("Missing the sheet's timeline");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const reach = async () => {
      await expect
        .poll(async () => {
          const at = await toggle.boundingBox();
          if (at && at.y > box.y + 40 && at.y + at.height < box.y + box.height - 40) return true;
          await page.mouse.wheel(0, at && at.y > box.y + box.height / 2 ? 150 : -150);
          return false;
        })
        .toBe(true);
    };
    await reach();
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(rows).toHaveCount(held);
    for (const row of await rows.all()) await expect(row).toBeVisible();
    // Compact: each update is one line of a row, no card, and has no answers of its own.
    await expect(sheet.locator("[data-chat-card]")).toHaveCount(0);
    await expect(
      sheet
        .locator('[aria-label="Earlier results"], [data-lone-result]')
        .getByRole("button", { name: /^(Allow once|Decline)$/ }),
    ).toHaveCount(0);
    // Each update is one tap target at least 44pt tall, its second line 4px under its first.
    for (const row of await rows.all()) {
      expect((await row.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      const gap = await row.evaluate((article) => {
        const [first, second] = article.children;
        if (!first || !second) return null;
        return second.getBoundingClientRect().top - first.getBoundingClientRect().bottom;
      });
      if (gap === null) continue;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(4.5);
    }
    // The copy button keeps its own 44pt target.
    const copy = await fold.locator("[data-notice-copy] button").first().boundingBox();
    expect(copy && Math.min(copy.width, copy.height)).toBeGreaterThanOrEqual(44);
    await reach();
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(rows.first()).toBeHidden();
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
    for (const other of [own, more]) {
      expect(other && close && [other.width, other.height]).toEqual(
        close && [close.width, close.height],
      );
      expect(other && close && Math.abs(other.y - close.y)).toBeLessThan(1);
    }
    expect(own && own.height).toBeGreaterThanOrEqual(44);
    expect(own && more && own.x + own.width).toBeLessThanOrEqual(more?.x ?? 0);
    // Nothing shows through the header: its band beside the title looks the same with one part of
    // the conversation scrolled under it as with another.
    const title = await ui.getByRole("heading", { name: "Supervisor" }).boundingBox();
    if (!title || !own || !close) throw new Error("Missing the sheet's header");
    const band = {
      x: title.x + title.width,
      y: close.y,
      width: own.x - (title.x + title.width),
      height: close.height,
    };
    const shot = () => page.screenshot({ clip: band, animations: "disabled" });
    const position = () => timeline.evaluate((el) => el.scrollTop);
    await expect
      .poll(async () => {
        await page.mouse.wheel(0, 4000);
        return timeline.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop < 1);
      })
      .toBe(true);
    const bottom = await position();
    expect(bottom).toBeGreaterThan(200);
    const under = await shot();
    await page.mouse.wheel(0, -160);
    await expect.poll(position).toBeLessThan(bottom - 100);
    const stopped = await position();
    await expect.poll(position).toBe(stopped);
    expect((await shot()).equals(under)).toBe(true);
    // The button opens the list, as the floating one did.
    await button.click();
    const list = ui.getByRole("dialog", { name: "Your messages" });
    await expect(list).toBeVisible();
    await expect(list.getByRole("button", { name: /Check the game/ }).last()).toBeVisible();
    // The title and the list, with no line under the title.
    await expect(list).not.toContainText("Jump to a message");
    await expect(list).not.toHaveAttribute("aria-describedby", /./);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});

test("the phone's Supervisor sheet answers with one Needs you message and one suggestion, at 44pt", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(mobileDesktopSocket);
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(mobileDesktopSocket),
    client: { kind: "test", name: "phone status", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    // New since the fixture's look: a push, which needs the person's call.
    await control.requestAgent(
      { kind: "send", sessionId: cleanup.notes, text: "Please approve the push" },
      crypto.randomUUID(),
    );
    await expect
      .poll(() => control.agents.find((a) => a.id === cleanup.notes)?.status)
      .toBe("needs_input");
    await page.goto("/");
    await page.getByRole("button", { name: "Connect to desktop", exact: true }).click();
    const ui = page.frameLocator('iframe[title="Concors workspace"]');
    await ui.locator("[data-supervisor-button]").click();
    // The answer this open posted: the one with a Needs you line for this spec's push.
    const status = ui
      .locator("[data-supervisor-sheet] [data-status-message]")
      .filter({ has: ui.locator(`[data-needs-you-line="${cleanup.notes}"]`) })
      .last();
    await expect(status).toBeVisible({ timeout: 20_000 });
    // One Needs you message, as on a desktop: its count, then a line per waiting item, each one
    // 44pt target; no cards.
    const block = status.locator("[data-needs-you-message]");
    const lines = block.locator("[data-needs-you-line]");
    await expect(block.locator("h3")).toHaveText(`Needs you${await lines.count()}`);
    await expect(block.locator(`[data-needs-you-line="${cleanup.tests}"]`)).toHaveText(
      /Game QA wants to run its tests$/,
    );
    await expect(block.locator(`[data-needs-you-line="${cleanup.notes}"]`)).toHaveText(
      /Release editor wants to push to main$/,
    );
    await expect(status.locator("[data-chat-card]")).toHaveCount(0);
    const qa = status.locator(`[data-needs-you-line="${cleanup.tests}"]`).getByRole("button");
    expect((await qa.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    // No button in the message and no pills: one suggestion in the reply box, in plain words,
    // without the desktop's Tab hint; the box is a 44pt target.
    await expect(status.getByRole("button", { name: /^Allow/ })).toHaveCount(0);
    const sheet = ui.locator("[data-supervisor-sheet]");
    await expect(sheet.locator("[data-quick-pill]")).toHaveCount(0);
    const composer = sheet.getByRole("textbox", { name: /Message/ });
    await expect(composer).toHaveAttribute("placeholder", "Allow the safe request", {
      timeout: 20_000,
    });
    await expect(sheet.locator("[data-suggestion-key]")).toHaveCount(0);
    expect((await composer.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    // A tap on the suggestion fills it in; nothing is sent or answered until the person sends it.
    await composer.tap();
    await expect(composer).toHaveValue("Allow the safe request");
    // The phone has no Needs you dialog: a line opens its chat, as an Overview row does there.
    await qa.dispatchEvent("click");
    await expect(sheet).toHaveCount(0);
    await expect(ui.locator(".mobile-pane")).toBeVisible();
    expect(control.agents.find((a) => a.id === cleanup.tests)?.pending).toHaveLength(1);
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
