import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

/**
 * Holds the daemon's messages to the page from the first one `match` accepts, so each moment of a
 * turn lasts long enough to check; `release` lets them through, up to one or all. Released up to
 * one, it holds everything after it, whenever that arrives, until released again: a fast reply
 * can never slip through between two checks.
 */
function holdFrames(page: Page) {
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
  return page
    .routeWebSocket(/127\.0\.0\.1:7429\/ws/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((message) => server.send(message));
      gate.send = (frame) => ws.send(frame);
      server.onMessage((message) => {
        const text = typeof message === "string" ? message : message.toString();
        if (gate.match && (gate.queue.length || gate.match(text))) gate.queue.push(text);
        else ws.send(message);
      });
    })
    .then(() => gate);
}

/** Every state the turn's character shows, and when it leaves, recorded in the page. */
async function watchCharacter(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as Window & { characterStates?: string[] }).characterStates = seen;
    const note = () => {
      const row = document.querySelector("[data-turn-character]");
      const state = row?.querySelector(".supervisor-character")?.getAttribute("data-state");
      const now = row
        ? `${state ?? "?"}${row.hasAttribute("data-leaving") ? " leaving" : ""}`
        : "gone";
      if (seen.at(-1) !== now) seen.push(now);
    };
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state", "data-leaving"],
    });
  });
}
const statesSeen = (page: Page) =>
  page.evaluate(() => (window as Window & { characterStates?: string[] }).characterStates ?? []);

test("a bot's character stands beside its live line through a turn, and only in its own chat", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const gate = await holdFrames(page);
  const seeded = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
      name: "Bots",
    });
    const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
    const send = async (text: string) => {
      await composer.fill(text);
      await start.getByRole("button", { name: "Send message", exact: true }).click();
    };
    const row = start.locator("[data-turn-character]");
    const character = row.locator(".supervisor-character");

    // The Supervisor's own chat keeps the spinner.
    gate.match = (frame) => frame.includes('"kind":"assistant"');
    await send("Say hello");
    await expect(start.locator("[data-live-line]")).toBeVisible();
    await expect(row).toHaveCount(0);
    gate.release();
    await expect(start.getByText("Hello from Codex").last()).toBeVisible();

    // A workspace chat at work keeps it too.
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    await sidebar.locator(`[data-agent-id="${seeded.ui}"]`).click();
    const pane = page.locator("[data-pane-id]").filter({ has: page.locator("[data-live-line]") });
    await expect(pane.locator("[data-live-line]").first()).toBeVisible({ timeout: 20000 });
    await expect(page.locator("[data-turn-character]")).toHaveCount(0);

    // A bot of its own, with the look it was made with.
    const name = `Lookout ${String(Date.now()).slice(-5)}`;
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New bot" });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await dialog
      .getByRole("radiogroup", { name: "Body" })
      .getByRole("radio", { name: "Bear" })
      .check({ force: true });
    await dialog
      .getByRole("radiogroup", { name: "Color" })
      .getByRole("radio", { name: "Blue" })
      .check({ force: true });
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await chooseProvider(start);
    await watchCharacter(page);

    // A turn that runs a command and asks first: Attentive on send, Working on the step, Needs
    // input while it waits, then Success, and it leaves; "Worked for" follows.
    gate.match = (frame) => frame.includes('"kind":"tool"');
    await send("Please approve the test command");
    await expect(row).toBeVisible();
    await expect(character).toHaveAttribute("data-state", "attentive");
    await expect(character).toHaveAttribute("data-body-shape", "bear");
    await expect(character).toHaveAttribute("data-palette", "blue");
    // The live line's words and time stand to its right, with no spinner of their own.
    await expect(row.locator("[data-live-line]")).toBeVisible();
    await expect(row.locator("[data-live-line]")).toContainText(/…/);
    const [box, words] = [
      await character.boundingBox(),
      await row.locator("[data-live-line] .agent-shimmer").boundingBox(),
    ];
    // 28px, square.
    expect(box?.width).toBe(28);
    expect(box?.height).toBe(28);
    expect(words && box && words.x).toBeGreaterThan((box?.x ?? 0) + 28);
    expect(
      words && box && Math.abs(words.y + words.height / 2 - (box.y + box.height / 2)),
    ).toBeLessThanOrEqual(2);
    gate.release((frame) => frame.includes('"kind":"tool"'));
    await expect(character).toHaveAttribute("data-state", "working");
    await expect(row.locator("[data-live-line]")).toContainText("Running");
    gate.release();
    await expect(character).toHaveAttribute("data-state", "needsInput");
    await expect(row.locator("[data-live-line]")).toContainText("Waiting for your approval");
    await start
      .locator("[data-pending-input]")
      .getByRole("button", { name: "Allow once", exact: true })
      .click();
    await expect(start.getByText("All checks passed.")).toBeVisible({ timeout: 20000 });
    await expect(row).toHaveCount(0, { timeout: 10000 });
    await expect(start.getByText(/^Worked for/).last()).toBeVisible();
    // Success plays, lands, and the character leaves.
    const turn = await statesSeen(page);
    expect(turn.slice(0, 4)).toEqual(["gone", "attentive", "working", "needsInput"]);
    expect(turn.slice(-3)).toEqual(["success", expect.stringMatching(/ leaving$/), "gone"]);

    // Enough chat to scroll, then a reply that streams under its character, at the bottom.
    for (const text of ["long-reply one", "long-reply two"]) {
      await send(text);
      await expect(row).toHaveCount(0, { timeout: 10000 });
      await expect(start.getByText("All ten steps pass.").last()).toBeVisible();
    }
    const scroller = start.getByRole("log", { name: "Chat timeline" });
    // Taller than its window, so anything that changed height under the reply would move it.
    expect(await scroller.evaluate((el) => el.scrollHeight > el.clientHeight + 200)).toBe(true);
    await page.evaluate(() => {
      const w = window as Window & { characterStates?: string[] };
      if (w.characterStates) w.characterStates.length = 0;
    });
    gate.match = (frame) => frame.includes('"text":"Hello from "');
    await send("Say hello");
    await expect(row.locator("[data-live-line]")).toBeVisible();
    gate.release((frame) => frame.includes('"text":"Hello from "'));
    await expect(start.getByText(/^Hello from\s*$/).last()).toBeVisible();
    await expect(character).toHaveAttribute("data-state", "working");
    // The character sits under the reply, where the live line sits, and the chat is at its foot.
    const [reply, below] = [
      await start
        .getByText(/^Hello from\s*$/)
        .last()
        .boundingBox(),
      await row.boundingBox(),
    ];
    expect(reply && below && below.y).toBeGreaterThan((reply?.y ?? 0) + (reply?.height ?? 0) - 1);
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
      .toBeLessThanOrEqual(2);
    // Every frame from here to the end of the turn: where the reply sits and what the row does.
    const frames = page.evaluate(async () => {
      const samples: { top: number; phase: string; gap: number; height: number }[] = [];
      const end = performance.now() + 5000;
      while (performance.now() < end) {
        const replies = [
          ...document.querySelectorAll('[data-testid="supervisor-page"] [role="log"] p'),
        ].filter((p) => p.textContent?.startsWith("Hello from"));
        const reply = replies.at(-1);
        const row = document.querySelector("[data-turn-character]");
        const state = row?.querySelector(".supervisor-character")?.getAttribute("data-state");
        const replyBox = reply?.getBoundingClientRect();
        const rowBox = row?.getBoundingClientRect();
        samples.push({
          top: replyBox?.top ?? NaN,
          phase: !row ? "gone" : row.hasAttribute("data-leaving") ? "leaving" : (state ?? "?"),
          // Where the character's row stands under the row before it (the reply's, with its copy
          // row once the turn ends), and its height.
          gap:
            rowBox && row?.previousElementSibling
              ? rowBox.top - row.previousElementSibling.getBoundingClientRect().bottom
              : NaN,
          height: rowBox?.height ?? NaN,
        });
        (window as Window & { sampling?: boolean }).sampling = true;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return samples;
    });
    // Only once the page is sampling: released any sooner, the end of the turn can reach the page
    // before the first sample, which would then miss what Success changed.
    await page.waitForFunction(() => (window as Window & { sampling?: boolean }).sampling);
    gate.release();
    const samples = await frames;
    // Success taking over with the turn's end: the character's row keeps its height and its
    // place under the reply. The turn's end itself can move the chat (the reply's copy row
    // appears, the composer's steering hint goes), as at every turn's end in any chat; that move
    // is reported, not the character's. Leaving, and the row going, never move the reply: the row
    // closes smoothly between.
    const changes = samples.flatMap((sample, i) => {
      const before = samples[i - 1];
      return before && before.phase !== sample.phase
        ? [
            {
              from: before.phase,
              to: sample.phase,
              moved: Math.abs(sample.top - before.top),
              shifted: Math.abs(sample.gap - before.gap),
              grew: Math.abs(sample.height - before.height),
            },
          ]
        : [];
    });
    test.info().annotations.push({ type: "moves", description: JSON.stringify(changes) });
    // Sampling began while the turn was still live, before Success.
    expect(samples[0]?.phase).toMatch(/^(working|thinking)$/);
    // Live first (the reply finishing can turn Working to Thinking), then Success, always.
    const order = changes.map((c) => c.to).filter((to) => !/^(working|thinking)$/.test(to));
    expect(order[0]).toBe("success");
    expect(order).toContain("leaving");
    expect(order.at(-1)).toBe("gone");
    for (const change of changes) {
      const name = `${change.from}→${change.to}`;
      if (change.to === "gone") {
        expect(change.moved, name).toBeLessThanOrEqual(1);
        continue;
      }
      if (change.to === "leaving") expect(change.moved, name).toBeLessThanOrEqual(1);
      else {
        expect(change.shifted, name).toBeLessThanOrEqual(1);
        expect(change.grew, name).toBeLessThanOrEqual(1);
      }
    }
    await expect(start.getByText(/^Worked for/).last()).toBeVisible();

    // A failed turn: Error beside its failed line while that is the last thing in the chat.
    await send("Please fail this check");
    const failed = start.locator("[data-turn-character]").filter({ hasText: "Failed" });
    await expect(failed).toBeVisible({ timeout: 20000 });
    await expect(failed.locator(".supervisor-character")).toHaveAttribute("data-state", "error");

    // A stopped turn: it leaves at once, without Success.
    await page.evaluate(() => {
      const w = window as Window & { characterStates?: string[] };
      if (w.characterStates) w.characterStates.length = 0;
    });
    await send("Review the build and hold for feedback");
    await expect(failed).toHaveCount(0);
    await expect(character).toHaveAttribute("data-state", /working|attentive|thinking/);
    await start.getByRole("button", { name: "Interrupt agent", exact: true }).click();
    await expect(row).toHaveCount(0, { timeout: 2000 });
    expect(await statesSeen(page)).not.toContain("success");

    // Clean up: the shared daemon keeps at most 16 bots.
    const id = await bots.getByRole("button", { name, exact: true }).getAttribute("data-bot-id");
    await page.locator(`[data-bot-row="${id}"]`).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("dialog", { name: `Delete “${name}”?` })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
  } finally {
    await seeded();
  }
});
