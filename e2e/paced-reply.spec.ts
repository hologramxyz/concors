import { tmpdir } from "node:os";
import { chooseProvider } from "./support/agents";
import { seedProject } from "./support/projects";
import { expect, signedIn, test } from "./signed-in";

// A harness can hand over its whole reply at once. In a project's agent chat it is written out
// from its first word, as a streamed one is, and reopened history is shown as it is.
test("a project chat writes out a reply that arrives whole", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  await seedProject(page, "Website", tmpdir());
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);

  // The length of the last reply on every frame it changed.
  await page.evaluate(() => {
    const lengths: number[] = [];
    Object.assign(window, { replyLengths: lengths });
    requestAnimationFrame(function frame() {
      const replies = document.querySelectorAll("[role=log] article:not(.mobile-user-bubble)");
      const length =
        replies[replies.length - 1]?.querySelector(".chat-markdown")?.textContent.length;
      if (length && lengths[lengths.length - 1] !== length) lengths.push(length);
      requestAnimationFrame(frame);
    });
  });
  const box = page.getByRole("textbox", { name: "Message Codex" });
  await box.fill("whole-live");
  await box.press("Enter");
  const log = page.getByRole("log");
  await expect(log).toContainText("part 6:");
  await expect(log.getByRole("button", { name: "Copy message", exact: true })).toBeVisible();

  const lengths = await page.evaluate(
    () => (window as unknown as { replyLengths: number[] }).replyLengths,
  );
  const whole = lengths[lengths.length - 1] ?? 0;
  expect(lengths.length).toBeGreaterThan(3);
  expect(lengths[0]).toBeLessThan(whole / 4);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));

  await page.reload();
  await expect(page.getByRole("log")).toContainText("part 6:");
  const reopened = await page.evaluate(() => {
    const reply = document.querySelector("[role=log] article:not(.mobile-user-bubble)");
    return reply?.querySelector(".chat-markdown")?.textContent.length;
  });
  expect(reopened).toBe(whole);
});

// The chat keeps to its end while a long reply is written, at a phone's width as well, and a reader
// who scrolls up part of the way through keeps their place.
for (const size of [
  { name: "a desktop", width: 1280, height: 800 },
  { name: "a phone", width: 390, height: 844 },
]) {
  test(`a project chat on ${size.name} follows a reply being written until the reader scrolls up`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: size.width, height: size.height });
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Website", tmpdir());
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const box = page.getByRole("textbox", { name: "Message Codex" });
    const log = page.getByRole("log");
    const left = () =>
      log.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

    // How far the log was from its end, at most, each time its content grew. Read once the frame
    // is over, after the chat's own observer whichever was made first, and only if nothing has
    // been written since: what is written between frames is followed in the next one.
    await page.evaluate(() => {
      const seen = { most: 0, grew: 0 };
      Object.assign(window, { replyFollow: seen });
      const log = document.querySelector("[role=log]");
      if (!log?.firstElementChild) throw new Error("The log");
      const content = log.firstElementChild;
      let height = 0;
      const drawn = new MessageChannel();
      drawn.port1.onmessage = () => {
        if (content.getBoundingClientRect().height !== height) return;
        seen.grew += 1;
        seen.most = Math.max(seen.most, log.scrollHeight - log.scrollTop - log.clientHeight);
      };
      new ResizeObserver(([entry]) => {
        height = entry?.target.getBoundingClientRect().height ?? 0;
        drawn.port2.postMessage(null);
      }).observe(content);
    });
    await box.fill("whole-live-long");
    await box.press("Enter");
    await expect(log).toContainText("part 30:", { timeout: 30_000 });
    await expect(log.getByRole("button", { name: "Copy message", exact: true })).toBeVisible();
    await expect.poll(left).toBeLessThanOrEqual(1);
    const follow = await page.evaluate(
      () => (window as unknown as { replyFollow: { most: number; grew: number } }).replyFollow,
    );
    expect(follow.grew).toBeGreaterThan(3);
    expect(follow.most).toBeLessThanOrEqual(1);

    await box.fill("whole-live-long again");
    await box.press("Enter");
    const last = log.locator("article:not(.mobile-user-bubble)").last();
    await expect(last).toContainText("part 12:", { timeout: 30_000 });
    await log.hover();
    await page.mouse.wheel(0, -500);
    await expect(last).toContainText("part 30:", { timeout: 30_000 });
    await page.waitForTimeout(1500);
    expect(await left()).toBeGreaterThan(300);
  });
}
