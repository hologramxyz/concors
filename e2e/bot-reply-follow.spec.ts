import { createLocalBot } from "./support/bot-dock";
import { expect, signedIn, test } from "./signed-in";

// A reply that arrives whole is written out over many frames. Through all of them the log stays at
// its end unless the reader scrolls up, and the prompt is one bubble that does not move in the log.
test("a bot chat follows a reply being written out and shows its prompt once", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await page.goto("/");
  await createLocalBot(page, "Engineer");
  // A slow device, where frames come late and a reply grows by a lot between two of them.
  const device = await page.context().newCDPSession(page);
  await device.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const prompt = page.getByPlaceholder("Message @engineer");
  const log = page.getByRole("log", { name: "Conversation" });
  // The new bot's chat is still opening, and what is watched below is this log.
  await expect(log).toBeVisible();
  const left = () =>
    log.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);
  for (const [turn, text] of ["whole-live-long", "whole-live-quick", "whole-live-long"].entries()) {
    const sent = `${text} ${turn}`;
    const seen = await page.evaluateHandle((sent) => {
      const seen = { most: 0, places: new Set<number>(), jump: false, done: false };
      const log = document.querySelector<HTMLElement>('[role="log"][aria-label="Conversation"]');
      const look = () => {
        if (seen.done || !log) return;
        const own = [...log.querySelectorAll<HTMLElement>("[data-own-bubble]")].filter(
          (bubble) => bubble.textContent === sent,
        );
        seen.most = Math.max(seen.most, own.length);
        const [first] = own;
        if (first)
          seen.places.add(
            Math.round(
              first.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop,
            ),
          );
        if (document.querySelector('button[aria-label="Jump to latest"]')) seen.jump = true;
        requestAnimationFrame(look);
      };
      look();
      return seen;
    }, sent);
    await prompt.fill(sent);
    await prompt.press("Enter");
    const parts = text === "whole-live-long" ? 30 : 6;
    await expect(log.locator("[data-bot-bubble]").last()).toContainText(`part ${parts}:`, {
      timeout: 30_000,
    });
    await expect.poll(left, { timeout: 5000 }).toBeLessThanOrEqual(1);
    // Still there once the turn has ended and the stored reply has taken the live one's place.
    await page.waitForTimeout(2500);
    expect(await left()).toBeLessThanOrEqual(1);
    const { most, places, jump } = await seen.evaluate((seen) => {
      seen.done = true;
      return { most: seen.most, places: [...seen.places], jump: seen.jump };
    });
    expect(most).toBe(1);
    // Its entrance rises a few pixels; a second bubble taking its place moved it by a line or more.
    expect(Math.max(...places) - Math.min(...places)).toBeLessThan(8);
    expect(jump).toBe(false);
  }
  // Scrolling up still leaves the end: the reply is written out below, out of sight.
  await prompt.fill("whole-live-long last");
  await prompt.press("Enter");
  await expect(log.locator("[data-bot-bubble]").last()).toContainText("part 1:");
  await log.hover();
  await page.mouse.wheel(0, -600);
  await expect(log.locator("[data-bot-bubble]").last()).toContainText("part 30:", {
    timeout: 30_000,
  });
  await page.waitForTimeout(1000);
  expect(await left()).toBeGreaterThan(300);
  // "New messages" when the reply was stored after they left.
  await expect(page.getByRole("button", { name: /^(Jump to latest|New messages)$/ })).toBeVisible();
});

// The log is brought to its end every frame while a reply is written, so a wheel turned up between
// two of them does not move the log up on the whole: the wheel itself is what says the reader left.
test("a bot chat keeps the reader's place when they scroll up while a reply is written", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: "dark" });
  await signedIn(page);
  await page.goto("/");
  await createLocalBot(page, "Engineer");
  const device = await page.context().newCDPSession(page);
  const prompt = page.getByPlaceholder("Message @engineer");
  const log = page.getByRole("log", { name: "Conversation" });
  const left = () =>
    log.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);
  const last = log.locator("[data-bot-bubble]").last();
  for (const turn of [0, 1, 2]) {
    await prompt.fill(`whole-live-long ${turn}`);
    await prompt.press("Enter");
    // Part of the way through, as late as a third of a second before the last word.
    await expect(last).toContainText(`part ${10 + turn * 6}:`, { timeout: 30_000 });
    // A wheel as a person turns it: over several frames, not in one.
    const box = await log.boundingBox();
    if (!box) throw new Error("The log");
    await device.send("Input.synthesizeScrollGesture", {
      x: Math.round(box.x + box.width / 2),
      y: Math.round(box.y + box.height / 2),
      yDistance: 600,
      speed: 2400,
      gestureSourceType: "mouse",
    });
    await expect(last).toContainText("part 30:", { timeout: 30_000 });
    await page.waitForTimeout(2500);
    expect(await left()).toBeGreaterThan(300);
    // "New messages" when the reply was stored after they left.
    const back = page.getByRole("button", { name: /^(Jump to latest|New messages)$/ });
    await expect(back).toBeVisible();
    await back.click();
    await expect.poll(left, { timeout: 5000 }).toBeLessThanOrEqual(1);
  }
});
