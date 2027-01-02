import { expect, test } from "./signed-in.ts";
import { mockMessage, openMockTeam, openRoom } from "./support/mock-team.ts";

const me = { userId: "e2e-user" };
const scout = { botId: "scout" };
const text = "The first pass is up, and the tests are green. ".repeat(4);
const many = (count: number, id: string, thread: string | null = null) =>
  Array.from({ length: count }, (_, index) =>
    mockMessage(`${id}${index}`, index % 2 ? scout : me, text, 200 - index, thread),
  );

test("Jump to latest is centred 16 above the composer, in a channel, a bot chat and their threads", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openMockTeam(page, {
    design: [...many(20, "m"), ...many(14, "r", "m19")],
    scout: [...many(20, "d"), ...many(14, "s", "d19")],
  });
  for (const room of ["design", "scout"] as const) {
    await openRoom(page, room);
    await page.locator("[data-team-thread-summary]").press("Enter");
    await expect(page.locator("[data-team-thread-panel]")).not.toHaveAttribute("style", /width/);
    const jumps = page.getByRole("button", { name: "Jump to latest" });
    await expect(jumps).toHaveCount(0);
    const lists = page.locator(
      "[data-team-conversation] .ds-edge-fade > .overflow-y-auto:first-child",
    );
    // Opening a thread resizes the main conversation. Scroll only after the
    // panel is in place, so wrapping the messages cannot undo the gesture.
    await expect(lists).toHaveCount(2);
    for (const list of await lists.all()) {
      await list.hover();
      await page.mouse.wheel(0, -400);
    }
    await expect(jumps).toHaveCount(2);
    for (const [index, composer] of (await page.locator("[data-team-composer]").all()).entries()) {
      const [button, box] = [await jumps.nth(index).boundingBox(), await composer.boundingBox()];
      if (!button || !box) throw new Error("Not on screen");
      expect(box.y - (button.y + button.height)).toBeCloseTo(16, 0);
      // In the corner with the bots a thread's reply box ends beside them; the button stays over
      // the middle of the messages.
      const beside = await composer.evaluate((element) => {
        const style = element.parentElement && getComputedStyle(element.parentElement);
        return style ? parseFloat(style.paddingRight) - parseFloat(style.paddingLeft) : 0;
      });
      expect(button.x + button.width / 2).toBeCloseTo(box.x + (box.width + beside) / 2, 0);
    }
    await jumps.last().click();
    await expect(jumps).toHaveCount(1);
    await jumps.click();
    await expect(jumps).toHaveCount(0);
    await page.getByRole("button", { name: "Close thread" }).click();
  }
});
