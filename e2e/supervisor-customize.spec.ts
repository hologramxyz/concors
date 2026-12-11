import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import {
  seedSupervisorWorkspaces,
  sendToChat,
  setSupervisorLook,
  supervisorSession,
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

const choose = async (dialog: Locator, group: string, name: string) =>
  dialog
    .getByRole("radiogroup", { name: group, exact: true })
    .getByRole("radio", { name, exact: true })
    .check({ force: true });

/** The Supervisor's page, opened from its sidebar row. */
async function openPage(page: Page) {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  const main = page.locator("[data-supervisor-main]");
  await expect(main).toBeVisible();
  return main;
}

test("Customize opens from the row's menu and the page's avatar, as the prototype's dialog, and saves with the machine", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const seeded = await seedSupervisorWorkspaces(URL, { delegate: false });
  try {
    const main = await openPage(page);
    const row = page.locator("[data-supervisor-nav]");

    // From the page's avatar: titled "Customize Supervisor", on the default look, the Name field
    // under the character and no name picks; Save waits for a change.
    await main.getByRole("button", { name: "Customize Supervisor" }).click();
    const dialog = page.getByRole("dialog", { name: "Customize Supervisor" });
    await expect(dialog).toBeVisible();
    const name = dialog.getByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue("Supervisor");
    await expect(name).toBeFocused();
    await expect(dialog.getByRole("group", { name: "Name picks" })).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Create" })).toHaveCount(0);
    const preview = dialog.locator("[data-bot-preview] .supervisor-character");
    await expect(preview).toHaveAttribute("data-body-shape", "supervisor");
    await expect(preview).toHaveAttribute("data-palette", "yellow");
    await expect(preview).toHaveAttribute("data-material", "solid");
    await expect(preview).toHaveAttribute("data-face", "face-01");
    // The prototype's layout: the board at the left (character, Name, Save under it), the four
    // groups at the right in order.
    const groups = dialog.getByRole("radiogroup");
    await expect(groups).toHaveCount(4);
    expect(
      await groups.evaluateAll((all) => all.map((group) => group.firstElementChild?.textContent)),
    ).toEqual(["Body", "Color", "Material", "Face"]);
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeDisabled();
    const [board, field, button, side] = [
      await dialog.locator("[data-bot-board] [data-bot-preview]").boundingBox(),
      await name.boundingBox(),
      await save.boundingBox(),
      await dialog.locator("[data-bot-dialog-side]").boundingBox(),
    ];
    expect((field?.y ?? 0) > (board?.y ?? 0) + (board?.height ?? 0) - 1).toBe(true);
    expect((button?.y ?? 0) > (field?.y ?? 0)).toBe(true);
    expect((side?.x ?? 0) > (board?.x ?? 0) + (board?.width ?? 0)).toBe(true);

    // A change enables Save; back to where it started, nothing to save.
    await choose(dialog, "Body", "Bear");
    await choose(dialog, "Color", "Blue");
    await expect(save).toBeEnabled();
    await choose(dialog, "Body", "Supervisor");
    await choose(dialog, "Color", "Yellow");
    await expect(save).toBeDisabled();
    await name.fill("Ada");
    await expect(save).toBeEnabled();
    await name.fill("");
    await expect(save).toBeDisabled();
    await name.fill("Ada");
    await choose(dialog, "Body", "Bear");
    await choose(dialog, "Color", "Blue");
    await save.click();
    await expect(dialog).toHaveCount(0);

    // Kept by the machine: after a reload it opens again on the saved name and look, from the
    // sidebar row's menu.
    await page.reload();
    await expect(page.locator("[data-supervisor-main]")).toBeVisible();
    // Its page and composer take the name.
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("Ada");
    await expect(main.getByRole("textbox", { name: /Message/ })).toHaveAttribute(
      "placeholder",
      "Message Ada",
    );
    await row.hover();
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Customize" }).click();
    await expect(dialog).toBeVisible();
    await expect(name).toHaveValue("Ada");
    await expect(preview).toHaveAttribute("data-body-shape", "bear");
    await expect(preview).toHaveAttribute("data-palette", "blue");
    await expect(save).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  } finally {
    // Other specs share the daemon: the default look and name again.
    await setSupervisorLook(URL, DEFAULT_LOOK, "Supervisor");
    await seeded();
  }
});

test("the saved name shows everywhere the Supervisor appears", async ({ page }) => {
  test.setTimeout(120_000);
  const seeded = await seedSupervisorWorkspaces(URL, { delegate: false, work: true });
  try {
    await setSupervisorLook(URL, DEFAULT_LOOK, "Ada");
    const main = await openPage(page);
    const row = page.locator("[data-supervisor-nav]");
    // The sidebar row, the page's heading and its avatar's button.
    await expect(row.locator("[data-supervisor-nav-name]")).toHaveText("Ada");
    await expect(main.getByRole("heading", { level: 1 })).toHaveText("Ada");
    await expect(main.getByRole("button", { name: "Customize Ada" })).toBeVisible();
    // Asking on a List row and a Board card: named and titled for it.
    await page.locator("[data-overview-nav]").click();
    const views = page.getByRole("tablist", { name: "Overview view" });
    await views.getByRole("tab", { name: "List" }).click();
    const waiting = page.locator("[data-overview-needs-row]").first();
    await expect(waiting).toBeVisible({ timeout: 20_000 });
    const rowAsk = waiting.getByRole("button", { name: "Ask Ada", exact: true });
    await expect(async () => {
      await page.mouse.move(0, 0);
      await rowAsk.hover();
      await expect(page.getByRole("tooltip")).toHaveText("Ask Ada", { timeout: 1500 });
    }).toPass();
    await expect(page.getByRole("button", { name: "Ask Supervisor" })).toHaveCount(0);
    await views.getByRole("tab", { name: "Board" }).click();
    const cardAsk = page
      .locator('[data-board-column="Needs you"] [data-board-card]')
      .first()
      .getByRole("button", { name: "Ask Ada", exact: true });
    await expect(async () => {
      await page.mouse.move(0, 0);
      await cardAsk.hover();
      await expect(page.getByRole("tooltip")).toHaveText("Ask Ada", { timeout: 1500 });
    }).toPass();
    // The Needs you popup's reply box, from the row's count circle.
    await row.locator("[data-needs-you-circle]").click();
    const popup = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(popup).toBeVisible();
    await expect(popup.getByPlaceholder("Ask Ada about this")).toBeVisible();
    await expect(popup.getByRole("button", { name: "Send to Ada" })).toBeAttached();
    // Its character, still, at the composer's left; nothing on the popup's top edge.
    await expectMark(popup.locator("[data-needs-you-reply]"), 16, {
      body: "supervisor",
      palette: "yellow",
    });
    await expect(
      popup.locator('[data-needs-you-reply] [data-bot-character="supervisor"]'),
    ).toHaveAttribute("data-motion", "still");
    // Elsewhere only at the start of its pick's line, which says the pick is its own.
    await expect(
      popup.locator(
        '[data-bot-character="supervisor"]:not([data-needs-you-reply] *, [data-supervisor-pick] *)',
      ),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
  } finally {
    await setSupervisorLook(URL, DEFAULT_LOOK, "Supervisor");
    await seeded();
  }
});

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

/** The Supervisor's character in `scope`, `size` px, in `look`. */
async function expectMark(scope: Locator, size: number, look: { body: string; palette: string }) {
  // The character, once it stands in for the flat mark it loads behind.
  const mark = scope
    .locator('[data-bot-character="supervisor"]:has(.supervisor-character)')
    .first();
  await mark.waitFor();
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
  test.setTimeout(120_000);
  const seeded = await seedSupervisorWorkspaces(URL, { delegate: false, work: true });
  try {
    const main = await openPage(page);
    const row = page.locator("[data-supervisor-nav]");
    const header = page.locator("[data-supervisor-header]");
    const yellow = { body: "supervisor", palette: "yellow" };
    const blue = { body: "bear", palette: "blue" };

    // With nothing saved, every mark draws the default look: the sidebar row (13px, its icons'
    // size, still) and the page's floating character (40px, the prototype's size, alive).
    await expectMark(row, 13, yellow);
    await expect(row.locator("[data-bot-character]")).toHaveAttribute("data-motion", "still");
    await expectMark(header, 40, yellow);
    await expect(header.locator("[data-bot-character]")).toHaveAttribute("data-motion", "idle");
    // Asking on a List row and a Board card (16px, still).
    await page.locator("[data-overview-nav]").click();
    const views = page.getByRole("tablist", { name: "Overview view" });
    await views.getByRole("tab", { name: "List" }).click();
    const listAsk = page
      .locator("[data-overview-needs-row]")
      .first()
      .getByRole("button", { name: "Ask Supervisor" });
    await expectMark(listAsk, 16, yellow);
    await views.getByRole("tab", { name: "Board" }).click();
    const cardAsk = page
      .locator('[data-board-column="Needs you"] [data-board-card]')
      .first()
      .getByRole("button", { name: "Ask Supervisor" });
    await expectMark(cardAsk, 16, yellow);
    await expect(cardAsk.locator("[data-bot-character]")).toHaveAttribute("data-motion", "still");
    expect(await expectEverywhere(page, yellow)).toBeGreaterThanOrEqual(3);

    // Saved: every mark takes the new look at once, with no reload.
    await row.hover();
    await row.getByRole("button", { name: /^Actions for / }).click();
    await page.getByRole("menuitem", { name: "Customize" }).click();
    const dialog = page.getByRole("dialog", { name: "Customize Supervisor" });
    await choose(dialog, "Body", "Bear");
    await choose(dialog, "Color", "Blue");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expectMark(row, 13, blue);
    await expectMark(cardAsk, 16, blue);
    await expectEverywhere(page, blue);
    await row.getByRole("button", { name: "Supervisor", exact: true }).click();
    await expect(main).toBeVisible();
    await expectMark(header, 40, blue);
    await expectEverywhere(page, blue);
  } finally {
    await setSupervisorLook(URL, DEFAULT_LOOK, "Supervisor");
    await seeded();
  }
});

/**
 * Holds the daemon's messages to the page from the first one `match` accepts, so each moment of a
 * turn lasts long enough to check; `release` lets them through, up to one or all.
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

type Watched = Window & { characterStates?: string[] };

/** Every state the page's character shows from now on, recorded in the page. */
async function watchCharacter(page: Page) {
  await page.evaluate(() => {
    const w = window as Watched;
    const seen: string[] = [];
    w.characterStates = seen;
    const note = () => {
      const now =
        document
          .querySelector("[data-supervisor-header] [data-bot-mark]")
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
const characterSeen = (page: Page) =>
  page.evaluate(() => {
    const w = window as Watched;
    const seen = [...(w.characterStates ?? [])];
    if (w.characterStates) w.characterStates.splice(0, w.characterStates.length - 1);
    return seen;
  });

/** Longer than Success plays, so a Success after Stop would have shown. */
const SUCCESS_WAIT = 2000;

test("the page's character acts the Supervisor's own turn, and only its own", async ({ page }) => {
  test.setTimeout(180_000);
  const gate = await holdFrames(page);
  const seeded = await seedSupervisorWorkspaces(URL, { delegate: false });
  const supervisor = page.getByTestId("supervisor-page");
  const interrupt = supervisor.getByRole("button", { name: "Interrupt agent", exact: true });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    await expect(supervisor).toBeVisible();
    await chooseProvider(page);
    const character = page.locator("[data-supervisor-header] [data-bot-mark]");
    await expect(character.locator(".supervisor-character")).toHaveAttribute(
      "data-material-status",
      "ready",
      { timeout: 15000 },
    );
    await expect(character).toHaveAttribute("data-character-state", "idle");
    const composer = supervisor.getByRole("textbox", { name: "Message Codex", exact: true });
    const send = async (text: string) => {
      await composer.fill(text);
      await composer.press("Enter");
    };

    // Nothing left waiting or running from earlier specs, which share the Supervisor.
    const waiting = supervisor.locator("[data-pending-input]");
    while (await waiting.count())
      await waiting
        .first()
        .getByRole("button", { name: /^(Dismiss|Cancel turn)$/ })
        .first()
        .click();
    if (await interrupt.count()) await interrupt.click();
    await expect(interrupt).toHaveCount(0, { timeout: 10000 });
    // A fresh conversation, so the turn's steps are all in the chat's window of items.
    await send("/clear");
    await expect(supervisor.locator("[data-bot-welcome]")).toBeVisible({ timeout: 20000 });
    // Its conversation now: /clear starts a new one.
    const session = await supervisorSession(URL);
    // Another chat at work does not move it.
    await sendToChat(URL, seeded.ui, "Say hello and hold", "working");
    await watchCharacter(page);
    await page.waitForTimeout(1000);
    expect(await characterSeen(page)).toEqual(["idle"]);

    // Sent, nothing back: Attentive; then each step the turn is on, Needs input while it waits
    // for approval, Success once it finishes, then idle.
    // Only the Supervisor's own tool steps: chats other specs left working send theirs too.
    const own = (frame: string) => frame.includes('"kind":"tool"') && frame.includes(session);
    // Held too: its turn's wait for approval, which can come before its first step.
    gate.match = (frame) =>
      own(frame) || (frame.includes('"needs_input"') && frame.includes(session));
    await send("Please approve the test command");
    await expect(character).toHaveAttribute("data-character-state", "attentive");
    await expect.poll(() => gate.queue.some(own)).toBe(true);
    const step = gate.queue.find(own) ?? "";
    expect(step).toContain('"type":"shell"');
    gate.send?.(asStep(step, { type: "thinking" }, "Thinking"));
    await expect(character).toHaveAttribute("data-character-state", "thinking");
    gate.send?.(asStep(step, { type: "files", fileOperation: "read", files: [] }, "Read app.ts"));
    await expect(character).toHaveAttribute("data-character-state", "reading");
    gate.send?.(asStep(step, { type: "search" }, "Grep previewWorks"));
    await expect(character).toHaveAttribute("data-character-state", "searching");
    gate.release(own);
    await expect(character).toHaveAttribute("data-character-state", "working");
    gate.release();
    await expect(character).toHaveAttribute("data-character-state", "needsInput");
    await supervisor
      .locator("[data-pending-input]")
      .getByRole("button", { name: "Allow once", exact: true })
      .click();
    await expect(supervisor.getByText("All checks passed.")).toBeVisible({ timeout: 20000 });
    await expect(character).toHaveAttribute("data-character-state", "idle", { timeout: 10000 });
    const turn = await characterSeen(page);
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

    // A reply too fast to see working still plays Success once.
    await send("Say hello");
    await expect(supervisor.getByText("Hello from Codex").last()).toBeVisible();
    await expect(character).toHaveAttribute("data-character-state", "idle", { timeout: 10000 });
    expect(await characterSeen(page)).toContain("success");

    // Its own turn failed: Error, while the failure is the last thing in the chat.
    await send("Please fail");
    await expect(character).toHaveAttribute("data-character-state", "error", { timeout: 10000 });
    await characterSeen(page);

    // Stopped: idle at once, with no Success.
    await send("Say hello and hold");
    await expect(character).toHaveAttribute("data-character-state", "working", {
      timeout: 10000,
    });
    await interrupt.click();
    await expect(character).toHaveAttribute("data-character-state", "idle", { timeout: 10000 });
    await page.waitForTimeout(SUCCESS_WAIT);
    expect(await characterSeen(page)).not.toContain("success");
    await expect(character).toHaveAttribute("data-character-state", "idle");
  } finally {
    gate.match = null;
    gate.release();
    // The Supervisor outlives each spec's cleanup; a turn left holding would refuse the next one.
    if (await interrupt.count()) await interrupt.click();
    await seeded();
  }
});
