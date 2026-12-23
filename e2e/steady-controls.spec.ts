import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

/**
 * A workspace save under half a second changes nothing a person can see (see `steady-save.ts`).
 * Every message from the machine is held for `hold.ms`, in order, so a save lasts that long, and
 * a command's answer a tenth of a second more: what the save changed (a split's new pane) is then
 * always drawn while the save is still under way, as it can be when the answer comes a little
 * after the change. With `localQueue`, the machine says it keeps no queue, so the app keeps queued
 * messages itself. A test driving the browser clock can hold just the command reply until
 * it has sampled the pending state.
 */
async function holdMessages(page: Page, { localQueue = false } = {}) {
  const hold: { ms: number; result?: Promise<void> } = { ms: 0 };
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    server.onMessage((raw) => {
      let message = raw;
      const parsed = JSON.parse(String(raw)) as { type?: string; capabilities?: string[] };
      if (localQueue && parsed.type === "daemon.ready") {
        parsed.capabilities = parsed.capabilities?.filter((name) => name !== "agent-queue");
        message = JSON.stringify(parsed);
      }
      if (hold.result && parsed.type === "workspace.result") {
        void hold.result.then(() => socket.send(message));
        return;
      }
      const wait = hold.ms && (parsed.type === "workspace.result" ? hold.ms + 100 : hold.ms);
      if (wait) setTimeout(() => socket.send(message), wait);
      else socket.send(message);
    });
  });
  return hold;
}

async function newChat(page: Page, name: string) {
  await signedIn(page);
  await page.goto("/");
  const directory = await mkdtemp(join(tmpdir(), "concors-steady-"));
  await seedProject(page, name, directory);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  const composer = page.getByRole("textbox", { name: "Message Codex" });
  await expect(composer).toBeEnabled();
  return { directory, composer };
}

/** What each frame shows, from now until `stopFrames`. */
async function startFrames(page: Page) {
  await page.evaluate(() => {
    const look = (element: Element) => {
      let opacity = 1;
      for (let at: Element | null = element; at; at = at.parentElement)
        opacity *= Number(getComputedStyle(at).opacity);
      return opacity;
    };
    const state = window as unknown as { frames: unknown[]; framesDone: boolean };
    state.frames = [];
    state.framesDone = false;
    const sample = () => {
      if (state.framesDone) return;
      const panes = [...document.querySelectorAll<HTMLElement>("[data-pane-id]")].filter(
        (pane) => pane.getClientRects().length,
      );
      const steer = [...document.querySelectorAll("[data-composer-queue] button")].find(
        (button) => button.textContent?.trim() === "Steer",
      );
      state.frames.push({
        saving: document.documentElement.hasAttribute("data-quick-save"),
        moving: !!document.querySelector("[data-panes-moving]"),
        panes: panes.map((pane) => ({
          first: pane === (window as unknown as { firstPane?: Element }).firstPane,
          height: Math.round(pane.getBoundingClientRect().height),
          // Every control drawn fainter than it is, by name, apart from an empty Send.
          dimmed: [...pane.querySelectorAll("button")]
            // Apart from the other ways to start, on their way out after the first message.
            .filter((button) => !button.closest("[inert]"))
            .filter((button) => button.getClientRects().length && look(button) < 0.99)
            .map((button) => button.getAttribute("aria-label") ?? button.textContent?.trim())
            // Stop fades as it comes and goes.
            .filter((name) => !["Send", "Send message", "Interrupt agent"].includes(name ?? "")),
        })),
        steer: steer
          ? {
              same: steer === (window as unknown as { firstSteer?: Element }).firstSteer,
              opacity: look(steer),
              cursor: getComputedStyle(steer).cursor,
              disabled: (steer as HTMLButtonElement).disabled,
            }
          : null,
        reconnect: [...document.querySelectorAll("p")].some((line) =>
          line.textContent?.startsWith("Reconnect to open workspace results"),
        ),
        results: [...document.querySelectorAll<HTMLElement>("[data-search-result]")].map(
          (result) => ({
            opacity: Number(getComputedStyle(result).opacity),
            disabled: result.getAttribute("aria-disabled") === "true",
          }),
        ),
      });
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

interface Frame {
  saving: boolean;
  /** A pane is sliding in or out, and what is in it fading with it. */
  moving: boolean;
  panes: { first: boolean; height: number; dimmed: string[] }[];
  steer: { same: boolean; opacity: number; cursor: string; disabled: boolean } | null;
  reconnect: boolean;
  results: { opacity: number; disabled: boolean }[];
}

const stopFrames = (page: Page) =>
  page.evaluate(() => {
    const state = window as unknown as { frames: Frame[]; framesDone: boolean };
    state.framesDone = true;
    return state.frames;
  });

test("a split slides its new pane in, the first one never drawn again, and nothing dims for its quick save", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const hold = await holdMessages(page);
  const { directory, composer } = await newChat(page, "Steady split");
  try {
    await composer.fill("Write a haiku");
    await composer.press("Enter");
    await expect(page.getByRole("log", { name: "Chat timeline" })).toContainText("haiku");
    await page.evaluate(() => {
      (window as unknown as { firstPane?: Element }).firstPane = [
        ...document.querySelectorAll("[data-pane-id]"),
      ].find((pane) => pane.getClientRects().length);
    });
    await page.getByRole("button", { name: "Pane actions", exact: true }).click();
    const split = page.getByRole("menuitem", { name: "Split vertically", exact: true });
    await expect(split).toBeVisible();
    hold.ms = 300;
    await startFrames(page);
    await split.click();
    await expect(page.locator("[data-pane-id]")).toHaveCount(2);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset["quickSave"]))
      .toBe(undefined);
    await page.waitForTimeout(200);
    const frames = await stopFrames(page);
    hold.ms = 0;
    const whole = frames[0]?.panes[0]?.height ?? 0;
    expect(frames.some((frame) => frame.saving && frame.panes.length === 2)).toBe(true);
    let height = whole;
    for (const frame of frames) {
      // The pane that was there is the same element throughout: it was never mounted again.
      expect(frame.panes.filter((pane) => pane.first)).toHaveLength(1);
      // It only ever gives room, down to its half; the new one has its half from the start.
      const own = frame.panes.find((pane) => pane.first)?.height ?? 0;
      // (It moves on whole pixels, from a height that may not be one.)
      expect(own).toBeLessThanOrEqual(height + (height === whole ? 1 : 0));
      height = own;
      const added = frame.panes.find((pane) => !pane.first);
      if (!added) expect(own).toBe(whole);
      else expect(Math.abs(added.height - whole / 2)).toBeLessThan(2);
      if (frame.moving) continue;
      if (added) expect(Math.abs(own - whole / 2)).toBeLessThan(2);
      // The new pane's Close, quick starts and the first pane's controls keep their look.
      expect(frame.panes.flatMap((pane) => pane.dimmed)).toEqual([]);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

for (const localQueue of [false, true])
  test(`a queued message's Steer${localQueue ? ", kept by the app," : ""} and the search hold their look through a quick save`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const hold = await holdMessages(page, { localQueue });
    const { directory, composer } = await newChat(
      page,
      localQueue ? "Steady local steer" : "Steady steer",
    );
    try {
      // "hold" keeps the turn running, so the next message waits in the queue.
      await composer.fill("Refactor the parser, hold");
      await composer.press("Enter");
      await expect(page.getByRole("button", { name: "Interrupt agent" })).toBeEnabled();
      await composer.fill("Also update the docs");
      await composer.press("ControlOrMeta+Enter");
      const steer = page.locator("[data-composer-queue]").getByRole("button", {
        name: "Steer",
        exact: true,
      });
      await expect(steer).toBeEnabled();
      await page.getByRole("button", { name: "Pane actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();
      const divider = page.getByRole("separator", { name: "Resize split" });
      await expect(divider).toHaveAttribute("aria-disabled", "false");
      await expect(steer).toBeEnabled();
      await steer.evaluate((button) => {
        (window as unknown as { firstSteer?: Element }).firstSteer = button;
      });
      const box = await divider.boundingBox();
      if (!box) throw new Error("No divider");
      // Give the search a fixed number of frames before acknowledging the resize.
      // Wall time for the renders and socket round trip can exceed the 500 ms busy threshold.
      const now = Date.now();
      await page.clock.install({ time: now });
      await page.clock.pauseAt(now + 1_000);
      const reply = Promise.withResolvers<undefined>();
      hold.result = reply.promise;
      await startFrames(page);
      // A resize saves; the search opened right after it shows during that save.
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x - 120, box.y + box.height / 2, { steps: 6 });
      await page.mouse.up();
      await page.clock.runFor(32);
      await page.keyboard.press("ControlOrMeta+k");
      await page.clock.runFor(240);
      await expect(page.locator("[data-search-result]").first()).toBeVisible();
      reply.resolve(undefined);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.dataset["quickSave"]))
        .toBe(undefined);
      await page.clock.runFor(200);
      const frames = await stopFrames(page);
      const saving = frames.filter((frame) => frame.saving);
      expect(saving.length).toBeGreaterThan(5);
      expect(saving.some((frame) => frame.results.length > 0)).toBe(true);
      for (const frame of frames) {
        // Steer stays where it was, as it looked, through the save.
        expect(frame.steer).toMatchObject({ same: true, opacity: 1 });
        expect(frame.reconnect).toBe(false);
        for (const result of frame.results) expect(result.opacity).toBe(1);
      }
      // Only its look holds: during the save it cannot be used, nor can a result be opened.
      expect(saving.every((frame) => frame.steer?.disabled)).toBe(true);
      // Its pointer too (while the divider is dragged, everything shows the resize cursor).
      expect(saving.every((frame) => frame.steer?.cursor === "pointer")).toBe(true);
      expect(saving.flatMap((frame) => frame.results).every((result) => result.disabled)).toBe(
        true,
      );
      expect(frames.at(-1)?.steer?.disabled).toBe(false);
      expect(frames.at(-1)?.results.every((result) => !result.disabled)).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
