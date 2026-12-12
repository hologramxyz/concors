import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { mockChatHistory } from "./support/chat-history.ts";
import { chooseProvider } from "./support/agents.ts";

test("a chat whose history reloads keeps the reader where they were, never at its top", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-reload-scroll-"));
  const history = await mockChatHistory(page);
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Reload in place", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const timeline = page.getByRole("log", { name: "Chat timeline" });
    await expect(timeline.getByText("History 0 message 639", { exact: true })).toBeVisible();
    await timeline.hover();
    await page.mouse.wheel(0, -1500);
    await expect(page.getByRole("button", { name: "Latest", exact: true })).toBeVisible();
    const reading = () =>
      timeline.evaluate((viewport) => {
        const top = viewport.getBoundingClientRect().top;
        const row = Array.from(viewport.querySelectorAll("[data-message-id]")).find(
          (item) => item.getBoundingClientRect().bottom > top,
        );
        return {
          id: row?.getAttribute("data-message-id"),
          offset: Math.round((row?.getBoundingClientRect().top ?? 0) - top),
        };
      });
    const before = await reading();
    // Watch every frame while the machine takes its time answering the reload.
    await timeline.evaluate((viewport) => {
      const frames: number[] = [];
      (window as unknown as { frames_: number[] }).frames_ = frames;
      const sample = () => {
        frames.push(viewport.scrollTop);
        requestAnimationFrame(sample);
      };
      sample();
    });
    const reads = history.requests.length;
    const release = history.pauseNext("latest");
    history.replay();
    await expect.poll(() => history.requests.length).toBeGreaterThan(reads);
    // While the reload is out, the chat still shows what the reader was on.
    await page.waitForTimeout(500);
    expect((await reading()).id).toBe(before.id);
    release();
    await page.waitForTimeout(800);
    const frames = await page.evaluate(() => (window as unknown as { frames_: number[] }).frames_);
    expect(Math.min(...frames)).toBeGreaterThan(200);
    const after = await reading();
    expect(after.id).toBe(before.id);
    expect(Math.abs(after.offset - before.offset)).toBeLessThanOrEqual(2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("dragging the scrollbar through a long chat moves steadily as pages of history load", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-drag-scroll-"));
  const history = await mockChatHistory(page);
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Drag through history", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const timeline = page.getByRole("log", { name: "Chat timeline" });
    await expect(timeline.getByText("History 0 message 639", { exact: true })).toBeVisible();
    await timeline.hover();
    // Read far back, so the window is full and holds older pages than the newest.
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, -1500);
      await page.waitForTimeout(80);
    }
    await expect.poll(() => timeline.locator("[data-message-id]").count()).toBe(240);
    for (let i = 0; i < 3; i++) history.append();
    await expect(page.getByRole("button", { name: "Latest", exact: true })).toBeVisible();
    await timeline.evaluate((viewport) => {
      const frames: number[] = [];
      (window as unknown as { frames_: number[] }).frames_ = frames;
      const sample = () => {
        frames.push(viewport.scrollTop);
        requestAnimationFrame(sample);
      };
      sample();
    });
    const box = await timeline.boundingBox();
    if (!box) throw new Error("Timeline missing");
    await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2);
    const bar = page.locator("[data-overlay-scrollbar]");
    await expect(bar).toHaveAttribute("data-visible", "");
    const thumb = await bar.boundingBox();
    if (!thumb) throw new Error("Scrollbar thumb missing");
    const x = thumb.x + thumb.width / 2;
    const y = thumb.y + thumb.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 60; step++) {
      await page.mouse.move(x, y + step * 12);
      await page.waitForTimeout(50);
    }
    await page.mouse.up();
    const frames = await page.evaluate(() => (window as unknown as { frames_: number[] }).frames_);
    // A page loading under the drag shifts the window back to keep the reader's message in place;
    // the drag then carries on from there, rather than leaping ahead past what was loaded.
    const moves = frames.slice(1).map((top, index) => top - (frames[index] ?? top));
    expect(moves.filter((move) => move > 1500)).toEqual([]);
    expect(moves.some((move) => move < -1500)).toBe(true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
