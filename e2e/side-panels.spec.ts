import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./signed-in.ts";
import { mockMessage, openMockTeam, openRoom } from "./support/mock-team.ts";
import { seedProject } from "./support/projects.ts";

const me = { userId: "e2e-user" };
const sam = { userId: "sam" };
const scout = { botId: "scout" };

/** Where a header and what is in it sit, from the header's left edge and the window's top. */
async function shape(header: Locator) {
  return header.evaluate((element) => {
    const from = element.getBoundingClientRect();
    const place = (part: Element | null | undefined) => {
      if (!part) throw new Error("Part of the header is missing");
      const box = part.getBoundingClientRect();
      return [box.top, box.height].map((value) => Math.round(value * 10) / 10);
    };
    const title = element.querySelector("h2, span.truncate");
    const close = [...element.querySelectorAll("button")].at(-1);
    if (!title || !close) throw new Error("No title or close button");
    const { fontSize, fontWeight } = getComputedStyle(title);
    return {
      row: place(element),
      title: place(title),
      titleLeft: Math.round(title.getBoundingClientRect().left - from.left),
      close: place(close),
      closeRight: Math.round(from.right - close.getBoundingClientRect().right),
      type: [fontSize, fontWeight],
    };
  });
}

const actions = (page: Page) =>
  page
    .locator("[data-page-header] button")
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().left));

test("a thread's header is a split pane's, at the same height, and the page's actions stay put", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-side-panels-"));
  try {
    await openMockTeam(page, {
      design: [
        mockMessage("m1", sam, "Can someone take the checklist?", 20),
        mockMessage("m2", me, "I can.", 12, "m1"),
      ],
      scout: [
        mockMessage("d1", me, "What is in review?", 9),
        mockMessage("d2", scout, "One task.", 8),
        mockMessage("d3", me, "Thanks.", 7, "d2"),
      ],
    });
    const thread = page.locator("[data-side-panel-header]");
    const shapes = [];
    for (const room of ["design", "scout"] as const) {
      await openRoom(page, room);
      const summary = page.locator("[data-team-thread-summary]");
      await expect(summary).toBeVisible();
      const before = await actions(page);
      await summary.press("Enter");
      await expect(thread.getByRole("heading", { name: "Thread" })).toBeVisible();
      await expect(page.locator("[data-team-thread-panel]")).not.toHaveAttribute("style", /width/);
      expect(await actions(page)).toEqual(before);
      shapes.push(await shape(thread));
      // The line runs the full height of the content area.
      const [panel, surface] = [
        await page.locator("[data-team-thread-panel]").boundingBox(),
        await page.locator(".workspace-surface").boundingBox(),
      ];
      expect([panel?.y, panel?.height]).toEqual([surface?.y, surface?.height]);
      // The two composers are level.
      const composers = await page
        .locator("[data-team-composer]")
        .evaluateAll((boxes) =>
          boxes.map((box) => box.getBoundingClientRect().toJSON() as DOMRect),
        );
      expect(composers.map((box) => [box.top, box.bottom])[1]).toEqual(
        composers.map((box) => [box.top, box.bottom])[0],
      );
      await page.getByRole("button", { name: "Close thread" }).click();
      await expect(thread).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Workspace: Northwind" }).click();
    await page.getByRole("menuitem", { name: "Personal", exact: true }).click();
    await seedProject(page, "Headers", directory);
    const pane = page.locator("[data-pane-id] header").filter({ visible: true }).first();
    const { titleLeft: _, ...split } = await shape(pane);
    for (const { titleLeft: __, ...own } of shapes) expect(own).toEqual(split);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("messages start and end where their composer does, in a channel, a bot chat and their threads", async ({
  page,
}) => {
  const text = "The first pass is up, and the tests are green. ".repeat(12);
  await openMockTeam(page, {
    design: [
      mockMessage("m1", sam, text, 20),
      mockMessage("m2", scout, text, 12),
      mockMessage("m3", me, text, 10, "m2"),
    ],
    scout: [
      mockMessage("d1", me, text, 9),
      mockMessage("d2", scout, text, 8),
      mockMessage("d3", me, text, 7, "d2"),
    ],
  });
  for (const room of ["design", "scout"] as const) {
    await openRoom(page, room);
    await page.locator("[data-team-thread-summary]").press("Enter");
    const thread = page.locator("[data-team-thread-panel]");
    await expect(thread).not.toHaveAttribute("style", /width/);
    for (const chat of [page.locator("[data-team-conversation] > div").first(), thread]) {
      const edges = await chat.evaluate((element) => {
        const boxes = (selector: string) =>
          [...element.querySelectorAll(selector)].map((part) => part.getBoundingClientRect());
        const composer = boxes("[data-team-composer]")[0];
        return {
          composer: [composer?.left, composer?.right],
          messages: [
            Math.min(...boxes("[data-team-message] [data-bot-avatar]").map((box) => box.left)),
            Math.max(...boxes("[data-team-text]").map((box) => box.right)),
          ],
        };
      });
      expect(edges.messages, room).toEqual(edges.composer);
    }
    await page.getByRole("button", { name: "Close thread" }).click();
  }
});

test("the replies of the open thread have the soft selected fill, and a ring only from the keyboard", async ({
  page,
}) => {
  await openMockTeam(page, {
    design: [
      mockMessage("m1", sam, "Who can review this?", 14),
      mockMessage("m2", me, "I can.", 12, "m1"),
    ],
    scout: [mockMessage("d1", scout, "One task.", 8), mockMessage("d2", me, "Thanks.", 7, "d1")],
  });
  for (const room of ["design", "scout"] as const) {
    await openRoom(page, room);
    const summary = page.locator("[data-team-thread-summary]");
    const look = () =>
      summary.evaluate((element) => {
        const { backgroundColor, boxShadow } = getComputedStyle(element);
        return {
          fill: backgroundColor !== "rgba(0, 0, 0, 0)",
          ring: / 1px(?:,|$)/.test(boxShadow),
        };
      });
    await expect.poll(look).toEqual({ fill: false, ring: false });
    await summary.click();
    await expect(page.locator("[data-team-thread-panel]")).not.toHaveAttribute("style", /width/);
    await page.mouse.move(0, 0);
    await expect.poll(look).toEqual({ fill: true, ring: false });
    await page.getByRole("button", { name: "Close thread" }).click();
    await page.mouse.move(0, 0);
    await expect.poll(look).toEqual({ fill: false, ring: false });
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    for (let i = 0; i < 60 && !(await summary.evaluate((e) => e === document.activeElement)); i++)
      await page.keyboard.press("Tab");
    await expect.poll(look).toEqual({ fill: false, ring: true });
  }
});

test("a thread resizes, remembers its width and leaves room for the conversation", async ({
  page,
}) => {
  await openMockTeam(page, {
    design: [mockMessage("m1", sam, "Any updates?", 20), mockMessage("m2", me, "Ready", 12, "m1")],
  });
  await openRoom(page, "design");
  const summary = page.locator("[data-team-thread-summary]");
  const panel = page.locator("[data-team-thread-panel]");
  const divider = page.getByRole("separator", { name: "Resize thread" });
  const widths = () =>
    page
      .locator("[data-team-conversation]")
      .evaluate((el) =>
        [el, el.firstElementChild, el.querySelector("[data-team-thread-panel]")].map((part) =>
          Math.round(part?.getBoundingClientRect().width ?? 0),
        ),
      );
  await summary.press("Enter");
  // The channel keeps 60% of the content area.
  await expect.poll(widths).toEqual([1096, 658, 438]);
  const layout = () =>
    panel.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const composer = el.querySelector("[data-team-composer]")?.getBoundingClientRect();
      const surface = el.closest(".workspace-surface")?.getBoundingClientRect();
      if (!composer || !surface) throw new Error("Missing thread layout");
      return {
        left: composer.left - box.left - el.clientLeft,
        right: box.right - composer.right,
        outside: surface.right - box.right,
      };
    });
  await expect.poll(layout).toMatchObject({ left: 16, right: 16 });
  // It runs to the window's edge, and the rail stays in the channel's column beside it: 16px from
  // the thread and above the channel's message box, wherever the divider is.
  expect((await layout()).outside).toBeLessThanOrEqual(1);
  const rail = page.locator('[data-bot-dock] button[title="Bots"]');
  const railGaps = async () => {
    const [bots, thread, box] = [
      await rail.boundingBox(),
      await panel.boundingBox(),
      await page.locator("[data-team-composer]").first().boundingBox(),
    ];
    return (
      bots &&
      thread &&
      box && {
        thread: Math.round(thread.x - bots.x - bots.width),
        box: Math.round(box.y - bots.y - bots.height),
      }
    );
  };
  await expect.poll(railGaps).toEqual({ thread: 16, box: 16 });
  await divider.hover();
  const edge = await divider.boundingBox();
  if (!edge) throw new Error("Missing thread divider");
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2 - 60, edge.y + edge.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(panel).toHaveCSS("width", "498px");
  await expect.poll(layout).toMatchObject({ left: 16, right: 16 });
  await expect.poll(railGaps).toEqual({ thread: 16, box: 16 });
  await page.getByRole("button", { name: "Close thread" }).click();
  await expect(panel).toHaveCount(0);
  await summary.press("Enter");
  await expect(panel).toHaveCSS("width", "498px");
  await divider.press("ArrowLeft");
  await expect(panel).toHaveCSS("width", "514px");
  // Dragged as far as it goes, the thread is as wide as the channel and no wider.
  await divider.hover();
  await page.mouse.down();
  await page.mouse.move(300, 400, { steps: 5 });
  await page.mouse.up();
  await expect.poll(widths).toEqual([1096, 548, 548]);
  // A wider choice, made in a larger window or before the limit, is held to half.
  await page.getByRole("button", { name: "Close thread" }).click();
  await expect(panel).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("concors.team.thread-width", "700"));
  await summary.press("Enter");
  await expect.poll(widths).toEqual([1096, 548, 548]);
  await page.setViewportSize({ width: 1080, height: 780 });
  await expect.poll(widths).toEqual([816, 408, 408]);
  await page.setViewportSize({ width: 580, height: 780 });
  await expect(divider).toBeHidden();
  await expect(panel).toHaveCSS("position", "absolute");
  // Over the channel the rail is beside the reply, 16px from it, and under the messages.
  await expect
    .poll(async () => {
      const [bots, box, log] = [
        await rail.boundingBox(),
        await panel.locator("[data-team-composer]").boundingBox(),
        await panel.locator(".overflow-y-auto").first().boundingBox(),
      ];
      return (
        bots &&
        box &&
        log && {
          gap: Math.round(bots.x - box.x - box.width),
          foot: Math.round(bots.y + bots.height - box.y - box.height),
          over: bots.y < log.y + log.height,
        }
      );
    })
    .toEqual({ gap: 16, foot: 0, over: false });
  await page.setViewportSize({ width: 1360, height: 850 });
  await expect.poll(widths).toEqual([1096, 548, 548]);
  await divider.dblclick();
  await expect.poll(widths).toEqual([1096, 658, 438]);
  // The default is a share, so it follows the window, down to the least a thread can be.
  await page.setViewportSize({ width: 1600, height: 850 });
  await expect.poll(widths).toEqual([1336, 802, 534]);
  await page.setViewportSize({ width: 1080, height: 780 });
  await expect.poll(widths).toEqual([816, 456, 360]);
});

test("private channels keep the lock across messages and threads, and only mentions use @", async ({
  page,
}) => {
  await openMockTeam(
    page,
    {
      design: [
        mockMessage("m1", scout, "Ready for review.", 20),
        mockMessage("m2", me, "Thanks @scout", 12, "m1"),
      ],
      scout: [],
    },
    "private",
  );
  await openRoom(page, "design");
  const channel = page.locator("[data-team-conversation]");
  const message = channel.getByRole("textbox", { name: "Message", exact: true });
  await expect(message).toHaveAccessibleDescription("Message private channel design");
  const lock = channel.locator("[data-team-composer] .lucide-lock");
  await expect(lock).toBeVisible();
  await expect(channel.locator("[data-message-author]")).toHaveText("scout");
  await expect(channel.getByText("Bot", { exact: true })).toBeVisible();
  const send = channel.getByRole("button", { name: "Send message" });
  await expect(send).toBeDisabled();
  await expect(send.locator(".lucide-arrow-up")).toBeVisible();
  await message.fill("Next");
  await expect(send).toBeEnabled();
  await expect(lock).toHaveCount(0);
  await message.clear();
  await channel.locator("[data-team-thread-summary]").press("Enter");
  const thread = channel.locator("[data-team-thread-panel]");
  await expect(thread.locator("[data-side-panel-header] .lucide-lock")).toBeVisible();
  await expect(thread).not.toContainText("#design");
  await expect(thread).toContainText("@scout");
  await expect(
    thread.getByRole("button", { name: "Send reply" }).locator(".lucide-arrow-up"),
  ).toBeVisible();
});

test("long code keeps its controls directly below the bot header as the reply scrolls", async ({
  page,
}) => {
  const code = ["```ts", ...Array.from({ length: 100 }, (_, i) => `const x${i} = ${i};`), "```"];
  await openMockTeam(page, {
    design: [],
    scout: [mockMessage("d1", scout, code.join("\n"), 8)],
  });
  await openRoom(page, "scout");
  const log = page.getByRole("log", { name: "Conversation" });
  const toolbar = log.locator("[data-code-header]");
  await expect(toolbar).toBeVisible();
  await log.evaluate((el) => (el.scrollTop = 400));
  await expect(toolbar).toBeInViewport();
  const offset = await toolbar.evaluate((el) => {
    const avatar = document.querySelector("[data-floating-agent-header]");
    if (!avatar) throw new Error("Missing floating bot header");
    return el.getBoundingClientRect().top - avatar.getBoundingClientRect().bottom;
  });
  expect(offset).toBeGreaterThanOrEqual(0);
  expect(offset).toBeLessThanOrEqual(48);
});
