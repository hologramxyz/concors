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
