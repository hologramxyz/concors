import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./signed-in.ts";
import { mockMessage, openMockTeam, openRoom } from "./support/mock-team.ts";

const me = { userId: "e2e-user" };
const sam = { userId: "sam" };
const scout = { botId: "scout" };
const long = "Can someone take the onboarding checklist today? It is the last thing we need. ";

/** Hovers a message and reads what its toolbar covers: its name, its words, and the top edge. */
async function hovered(page: Page, message: Locator) {
  await page.mouse.move(5, 5);
  const box = await message.boundingBox();
  const view = await message.evaluate((element) => {
    const fade = element.closest(".ds-edge-fade");
    return fade?.getBoundingClientRect().toJSON() as DOMRect;
  });
  if (!box) throw new Error("No message");
  const top = Math.max(box.y, view.top + 50);
  await page.mouse.move(box.x + 70, (top + Math.min(box.y + box.height, view.bottom)) / 2);
  await expect
    .poll(() =>
      message.evaluate((element) => {
        const more = element.querySelector('[aria-label="More actions"]');
        let part: Element | null | undefined = more;
        while (part && getComputedStyle(part).opacity === "1") part = part.parentElement;
        return part === null;
      }),
    )
    .toBe(true);
  return message.evaluate((element) => {
    const more = element.querySelector('[aria-label="More actions"]');
    const bar = more?.closest("[role=toolbar]") ?? more?.parentElement;
    if (!bar) throw new Error("No toolbar");
    const at = bar.getBoundingClientRect();
    const over = (root: Element | null) => {
      if (!root) return [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const found: string[] = [];
      const range = document.createRange();
      while (walker.nextNode()) {
        if (walker.currentNode.parentElement?.closest("[data-message-toolbar]")) continue;
        range.selectNodeContents(walker.currentNode);
        for (const line of range.getClientRects())
          if (
            line.right > at.left &&
            line.left < at.right &&
            line.bottom - 1 > at.top &&
            line.top + 1 < at.bottom
          )
            found.push(walker.currentNode.textContent?.slice(0, 30) ?? "");
      }
      return found;
    };
    const fade = element.closest(".ds-edge-fade");
    if (!fade) throw new Error("No scroll area");
    const inset = Number.parseFloat(getComputedStyle(fade).getPropertyValue("--edge-inset-start"));
    return {
      name: over(element.querySelector("[data-message-author]")),
      own: over(element.querySelector("[data-team-text]")),
      around: [...over(element.previousElementSibling), ...over(element.nextElementSibling)],
      inView: at.top >= fade.getBoundingClientRect().top + (inset || 0) - 0.5,
      overMessage: Math.round(at.bottom - element.getBoundingClientRect().top),
    };
  });
}

const clear = { name: [], own: [], around: [], inView: true };

for (const width of [1440, 1040])
  test(`a message's toolbar covers no name and no words in a ${width} window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openMockTeam(page, {
      design: [
        mockMessage("m1", sam, long.repeat(5), 60),
        mockMessage("m2", me, long.repeat(5), 40),
        mockMessage("m3", scout, long.repeat(4), 30),
        mockMessage("m4", me, "Short one.", 20),
        mockMessage("r1", me, long.repeat(3), 12, "m1"),
        mockMessage("r2", sam, "I can.", 10, "m1"),
      ],
      scout: [
        mockMessage("d1", me, long.repeat(4), 50),
        mockMessage("d2", scout, long.repeat(4), 49),
        mockMessage("d3", scout, "Yes.", 49),
        mockMessage("d4", me, long.repeat(4), 47),
        mockMessage("d5", scout, long.repeat(2), 46),
        mockMessage("s1", me, "Thanks.", 40, "d5"),
      ],
    });
    for (const room of ["design", "scout"] as const) {
      await openRoom(page, room);
      const log = page.getByRole("log", { name: "Conversation" });
      await expect(log.locator("[data-team-message]").first()).toBeVisible();
      await log.evaluate((element) => (element.scrollTop = 0));
      const first = room === "design" ? ["m1", "m2", "m3", "m4"] : ["d1", "d2", "d3", "d4"];
      for (const id of first)
        expect(await hovered(page, log.locator(`[data-team-message="${id}"]`)), id).toMatchObject(
          clear,
        );
      await page
        .locator(`[data-team-thread-summary="${room === "design" ? "m1" : "d5"}"]`)
        .press("Enter");
      const thread = page.locator("[data-team-thread-panel]");
      await expect(thread).not.toHaveAttribute("style", /width/);
      const replies = thread.locator("[data-team-message]");
      for (const message of await replies.all())
        expect(await hovered(page, message), "opened").toMatchObject(clear);
      // The message the thread is about is right under the panel's header.
      await replies.first().evaluate((message) => {
        const list = message.closest(".ds-edge-fade")?.firstElementChild;
        if (list) list.scrollTop = 0;
      });
      expect(await hovered(page, replies.first()), "under the header").toMatchObject(clear);
      await page.getByRole("button", { name: "Close thread" }).click();
    }
  });

test("a message whose top has scrolled away keeps its toolbar in view, clear of the name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1040, height: 500 });
  await openMockTeam(page, {
    design: [
      mockMessage("m1", sam, long.repeat(12), 60),
      mockMessage("m2", me, long.repeat(12), 40),
    ],
    scout: [],
  });
  await openRoom(page, "design");
  const log = page.getByRole("log", { name: "Conversation" });
  const second = log.locator('[data-team-message="m2"]');
  await expect(second).toBeVisible();
  for (const past of [-20, -5, 0, 10, 60]) {
    await second.evaluate((element, past) => {
      const list = element.closest<HTMLElement>("[role=log]");
      if (!list) throw new Error("No list");
      list.scrollTop +=
        element.getBoundingClientRect().top - list.getBoundingClientRect().top + past;
    }, past);
    expect(await hovered(page, second), String(past)).toMatchObject({ name: [], inView: true });
  }
});

test("opening a bot starts at the latest message without scrolling through history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1040, height: 800 });
  await openMockTeam(page, {
    design: [],
    scout: Array.from({ length: 10 }, (_, i) =>
      mockMessage("history-" + i, i % 2 ? scout : me, long.repeat(3), 20 - i),
    ),
  });
  // A glide from the top can move the hovered message out from under the
  // pointer. Read the first frame of the expanded chat, before a glide can finish.
  const [firstFrame] = await Promise.all([
    page.waitForFunction(() => {
      const log = document.querySelector<HTMLElement>('main [role="log"][data-agent-log]');
      if (
        !log?.querySelector('[data-team-message="history-9"]') ||
        !log.clientHeight ||
        log.scrollHeight <= log.clientHeight
      )
        return false;
      return { gap: log.scrollHeight - log.clientHeight - log.scrollTop };
    }),
    openRoom(page, "scout"),
  ]);
  const position = await firstFrame.jsonValue();
  expect(position && position.gap).toBeLessThanOrEqual(1);
});
