import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import {
  deleteBot,
  seedSupervisorWorkspaces,
  sendToChat,
  setSupervisorLook,
} from "./support/supervisor-fixture.ts";

const URL = "ws://127.0.0.1:7429/ws";
/** The package's default look: Supervisor body, Yellow, Flat ("solid"), face 01. */
const DEFAULT_LOOK = {
  schemaVersion: 2,
  body: "supervisor",
  palette: "yellow",
  material: "solid",
  face: "face-01",
  accessories: [],
};

/** Every one of the Supervisor's characters on the page: drawn, and each in `look`. */
async function expectEverywhere(page: Page, look: { body: string; palette: string }) {
  const marks = page.locator('[data-bot-character="supervisor"] .supervisor-character');
  await expect
    .poll(() =>
      marks.evaluateAll((all) =>
        all.map((el) =>
          [
            el.getAttribute("data-material-status"),
            el.getAttribute("data-body-shape"),
            el.getAttribute("data-palette"),
          ].join(" "),
        ),
      ),
    )
    .toEqual(expect.arrayContaining([`ready ${look.body} ${look.palette}`]));
  const seen = await marks.evaluateAll((all) =>
    all.map((el) => `${el.getAttribute("data-body-shape")} ${el.getAttribute("data-palette")}`),
  );
  expect(new Set(seen)).toEqual(new Set([`${look.body} ${look.palette}`]));
  return seen.length;
}

/** Clicks `tab` and says whether the avatar glided: the gliding picture appeared, with ink in it. */
async function glides(page: Page, tab: Locator) {
  await page.evaluate(() => {
    const w = window as Window & { glided?: boolean };
    w.glided = false;
    const seen = new MutationObserver(() => {
      const glide = document.querySelector("[data-kanban-glide]");
      if (!(glide instanceof HTMLCanvasElement) || !glide.width) return;
      const pixels = glide.getContext("2d")?.getImageData(0, 0, glide.width, glide.height).data;
      for (let i = 3; pixels && i < pixels.length; i += 4)
        if ((pixels[i] ?? 0) > 0) {
          w.glided = true;
          seen.disconnect();
          return;
        }
    });
    seen.observe(document.body, { childList: true, subtree: true });
  });
  await tab.click();
  await expect(page.locator("[data-kanban-glide]")).toHaveCount(0);
  return page.evaluate(() => (window as Window & { glided?: boolean }).glided);
}

/** The Supervisor's character in `scope`, `size` px, in `look`. */
async function expectMark(scope: Locator, size: number, look: { body: string; palette: string }) {
  const mark = scope.locator('[data-bot-character="supervisor"]').first();
  // A character out of sight does not draw until it is in view.
  await mark.scrollIntoViewIfNeeded();
  await expect(mark).toHaveCSS("width", `${size}px`);
  const character = mark.locator(".supervisor-character");
  await expect(character).toHaveAttribute("data-material-status", "ready", { timeout: 15000 });
  await expect(character).toHaveAttribute("data-body-shape", look.body);
  await expect(character).toHaveAttribute("data-palette", look.palette);
}

test("the Supervisor is its character, in the default look until the person saves another", async ({
  page,
}) => {
  test.setTimeout(120000);
  const cleanup = await seedSupervisorWorkspaces(URL);
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    const row = sidebar.locator('[data-bot-row="supervisor"]');
    const header = page.locator("[data-bot-header]");
    const owned = sidebar.locator(`[data-agent-id="${cleanup.notes}"] [data-chat-owner]`);
    const yellow = { body: "supervisor", palette: "yellow" };
    const blue = { body: "bear", palette: "blue" };

    // With nothing saved, every avatar draws the default look: the sidebar row (36px, still),
    // the page's avatar (40px), the chat rows it owns (16px).
    await expectMark(row, 36, yellow);
    await expect(row.locator("[data-bot-character]")).toHaveAttribute("data-motion", "still");
    await expectMark(header, 40, yellow);
    await expect(header.locator("[data-bot-character]")).toHaveAttribute("data-motion", "idle");
    await expectMark(owned, 16, yellow);
    // Over the Kanban, beside its name (28px), and on its cards (16px).
    const views = page.getByRole("tablist", { name: "Supervisor view" });
    await views.getByRole("tab", { name: /^Kanban/ }).click();
    await expect(page.locator("[data-board]")).toBeVisible();
    await expectMark(page.locator("[data-bot-title]"), 28, yellow);
    await expectMark(page.locator("[data-board-card]").first(), 16, yellow);
    expect(await expectEverywhere(page, yellow)).toBeGreaterThanOrEqual(4);
    await views.getByRole("tab", { name: "Chat" }).click();
    await expect(page.locator("[data-board]")).toHaveCount(0);

    // Its avatar opens its settings: titled "Supervisor", with no Name field and no name picks,
    // on its current look; Save waits for a change.
    await header.getByRole("button", { name: "Supervisor settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Supervisor" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveCount(0);
    await expect(dialog.getByRole("group", { name: "Name picks" })).toHaveCount(0);
    const preview = dialog.locator("[data-bot-preview] .supervisor-character");
    await expect(preview).toHaveAttribute("data-body-shape", "supervisor");
    await expect(preview).toHaveAttribute("data-palette", "yellow");
    await expect(preview).toHaveAttribute("data-material", "solid");
    await expect(preview).toHaveAttribute("data-face", "face-01");
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeDisabled();
    // The main button stands under the character on the board.
    const [board, button] = [
      await dialog.locator("[data-bot-board] [data-bot-preview]").boundingBox(),
      await save.boundingBox(),
    ];
    expect(board && button && button.y).toBeGreaterThan((board?.y ?? 0) + (board?.height ?? 0));
    for (const [group, name] of [
      ["Body", "Bear"],
      ["Color", "Blue"],
    ])
      await dialog
        .getByRole("radiogroup", { name: group, exact: true })
        .getByRole("radio", { name, exact: true })
        .check({ force: true });
    await expect(save).toBeEnabled();
    // Back to where it started: nothing to save.
    for (const [group, name] of [
      ["Body", "Supervisor"],
      ["Color", "Yellow"],
    ])
      await dialog
        .getByRole("radiogroup", { name: group, exact: true })
        .getByRole("radio", { name, exact: true })
        .check({ force: true });
    await expect(save).toBeDisabled();
    for (const [group, name] of [
      ["Body", "Bear"],
      ["Color", "Blue"],
    ])
      await dialog
        .getByRole("radiogroup", { name: group, exact: true })
        .getByRole("radio", { name, exact: true })
        .check({ force: true });
    await save.click();
    await expect(dialog).toHaveCount(0);

    // Saved: every avatar takes the new look at once, with no reload.
    await expectMark(row, 36, blue);
    await expectMark(header, 40, blue);
    await expectMark(owned, 16, blue);
    await expectEverywhere(page, blue);
    // The glide between Chat and Kanban still runs, with the new look, and lands in the header.
    expect(await glides(page, views.getByRole("tab", { name: /^Kanban/ }))).toBe(true);
    await expectMark(page.locator("[data-bot-title]"), 28, blue);
    await expectMark(page.locator("[data-board-card]").first(), 16, blue);
    await expectEverywhere(page, blue);
    expect(await glides(page, views.getByRole("tab", { name: "Chat" }))).toBe(true);
    await expectMark(header, 40, blue);

    // It opens again on the saved look; and from the sidebar row's menu too.
    await row.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Edit" }).click();
    await expect(preview).toHaveAttribute("data-body-shape", "bear");
    await expect(preview).toHaveAttribute("data-palette", "blue");
    await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  } finally {
    // Other specs share the daemon: the default look again.
    await setSupervisorLook(URL, DEFAULT_LOOK);
    await cleanup();
  }
});

/**
 * Holds the daemon's messages to the page from the first one `match` accepts, so each moment of a
 * turn lasts long enough to check; `release` lets them through, up to one or all. `inject` sends
 * the page a message of its own, as if the daemon had.
 */
async function holdFrames(page: Page) {
  const gate = {
    match: null as ((frame: string) => boolean) | null,
    queue: [] as string[],
    send: null as ((frame: string) => void) | null,
    release(until?: (frame: string) => boolean) {
      while (gate.queue.length) {
        const frame = gate.queue.shift() as string;
        gate.send?.(frame);
        if (until?.(frame)) {
          gate.match = () => true;
          return;
        }
      }
      gate.match = null;
    },
  };
  await page.routeWebSocket(/127\.0\.0\.1:7429\/ws/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => server.send(message));
    gate.send = (frame) => ws.send(frame);
    server.onMessage((message) => {
      const text = typeof message === "string" ? message : message.toString();
      if (gate.match && (gate.queue.length || gate.match(text))) gate.queue.push(text);
      else ws.send(message);
    });
  });
  return gate;
}

/**
 * `frame` with its running shell step made another kind of step, as an agent reports one: the
 * fixture's agent only runs commands, so the spec shows the page a reasoning step, a read and a
 * search in the same place.
 */
function asStep(frame: string, presentation: Record<string, unknown>, title: string) {
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    const presented = record["presentation"] as { type?: string } | undefined;
    if (record["kind"] === "tool" && presented?.type === "shell")
      return { ...record, title, presentation };
    return Object.fromEntries(Object.entries(record).map(([key, inner]) => [key, walk(inner)]));
  };
  return JSON.stringify(walk(JSON.parse(frame)));
}

type Watched = Window & { floatingStates?: string[] };

/** Every state the floating character shows from now on, recorded in the page. */
async function watchFloating(page: Page) {
  await page.evaluate(() => {
    const w = window as Watched;
    const seen: string[] = [];
    w.floatingStates = seen;
    const note = () => {
      const now =
        document
          .querySelector("[data-bot-header] [data-bot-mark]")
          ?.getAttribute("data-character-state") ?? "gone";
      if (seen.at(-1) !== now) seen.push(now);
    };
    note();
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-character-state"],
    });
  });
}
const floatingSeen = (page: Page) =>
  page.evaluate(() => {
    const w = window as Watched;
    const seen = [...(w.floatingStates ?? [])];
    if (w.floatingStates) w.floatingStates.splice(0, w.floatingStates.length - 1);
    return seen;
  });

test("the floating character acts the Supervisor's own turn, and only its own", async ({
  page,
}) => {
  test.setTimeout(180000);
  const gate = await holdFrames(page);
  const seeded = await seedSupervisorWorkspaces(URL, { delegate: false, bot: "Runner" });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const floating = page.locator("[data-bot-header] [data-bot-mark]");
    await expect(floating.locator(".supervisor-character")).toHaveAttribute(
      "data-material-status",
      "ready",
      { timeout: 15000 },
    );
    await expect(floating).toHaveAttribute("data-character-state", "idle");
    const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
    const send = async (text: string) => {
      await composer.fill(text);
      await start.getByRole("button", { name: "Send message", exact: true }).click();
    };
    // The chat keeps its layout: the spinner's live line, no groups or character of its own.
    const live = start.locator("[data-live-line]");

    // A bot at work does not move it.
    await sendToChat(URL, seeded.supervisor, "Say hello and hold", "working");
    await watchFloating(page);
    await page.waitForTimeout(1000);
    expect(await floatingSeen(page)).toEqual(["idle"]);

    // Sent, nothing back: Attentive; then each step the turn is on, Needs input while it waits
    // for approval, Success once it finishes, then idle.
    gate.match = (frame) => frame.includes('"kind":"tool"');
    await send("Please approve the test command");
    await expect(floating).toHaveAttribute("data-character-state", "attentive");
    await expect(live).toBeVisible();
    await expect(page.locator("[data-bot-group], [data-group-character]")).toHaveCount(0);
    await expect.poll(() => gate.queue.length).toBeGreaterThan(0);
    const step = gate.queue.find((frame) => frame.includes('"kind":"tool"')) ?? "";
    expect(step).toContain('"type":"shell"');
    gate.send?.(asStep(step, { type: "thinking" }, "Thinking"));
    await expect(floating).toHaveAttribute("data-character-state", "thinking");
    gate.send?.(asStep(step, { type: "files", fileOperation: "read", files: [] }, "Read app.ts"));
    await expect(floating).toHaveAttribute("data-character-state", "reading");
    gate.send?.(asStep(step, { type: "search" }, "Grep previewWorks"));
    await expect(floating).toHaveAttribute("data-character-state", "searching");
    gate.release((frame) => frame.includes('"kind":"tool"'));
    await expect(floating).toHaveAttribute("data-character-state", "working");
    gate.release();
    await expect(floating).toHaveAttribute("data-character-state", "needsInput");
    await expect(live).toContainText("Waiting for your approval");
    await start
      .locator("[data-pending-input]")
      .getByRole("button", { name: "Allow once", exact: true })
      .click();
    await expect(start.getByText("All checks passed.")).toBeVisible({ timeout: 20000 });
    await expect(floating).toHaveAttribute("data-character-state", "idle", { timeout: 10000 });
    const turn = await floatingSeen(page);
    expect(turn.slice(0, 6)).toEqual([
      "idle",
      "attentive",
      "thinking",
      "reading",
      "searching",
      "working",
    ]);
    expect(turn).toContain("needsInput");
    expect(turn.slice(-2)).toEqual(["success", "idle"]);
    // The chat still has no groups or character of its own.
    await expect(page.locator("[data-bot-group], [data-group-character]")).toHaveCount(0);

    // A reply too fast to see working still plays Success once.
    await send("Say hello");
    await expect(start.getByText("Hello from Codex").last()).toBeVisible();
    await expect(floating).toHaveAttribute("data-character-state", "idle", { timeout: 10000 });
    expect(await floatingSeen(page)).toContain("success");

    // Its own turn failed: Error, while the failure is the last thing in the chat.
    await send("Please fail");
    await expect(floating).toHaveAttribute("data-character-state", "error", { timeout: 10000 });
    await floatingSeen(page);

    // Stopped: idle at once, with no Success.
    await send("Say hello and hold");
    await expect(floating).toHaveAttribute("data-character-state", "working", { timeout: 10000 });
    await start.getByRole("button", { name: "Interrupt agent", exact: true }).click();
    await expect(floating).toHaveAttribute("data-character-state", "idle", { timeout: 10000 });
    await page.waitForTimeout(SUCCESS_WAIT);
    expect(await floatingSeen(page)).not.toContain("success");
    await expect(floating).toHaveAttribute("data-character-state", "idle");
  } finally {
    gate.match = null;
    gate.release();
    await seeded();
    if (seeded.botId) await deleteBot(URL, seeded.botId);
  }
});

/** Longer than Success plays, so a Success after Stop would have shown. */
const SUCCESS_WAIT = 2000;
