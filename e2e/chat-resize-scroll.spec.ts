import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { mockChatHistory } from "./support/chat-history.ts";
import { chooseProvider } from "./support/agents.ts";

const paragraph =
  "reviewed the release notes, fixed the broken links and tightened the upgrade section so it reads in one pass.";

// Replies of several paragraphs: every one above the reader rewraps when the pane's width does.
async function openLongChat(page: Page, directory: string, last?: string) {
  await mockChatHistory(page, undefined, (item) =>
    item.position % 2
      ? {
          ...item,
          kind: "assistant",
          title: "Codex",
          text:
            (item.position === 639 && last) ||
            Array.from({ length: 6 }, (_, part) => `Part ${part + 1}: ${paragraph}`).join("\n\n"),
        }
      : { ...item, text: `${item.text}: please check the release notes and the upgrade section.` },
  );
  await signedIn(page);
  await page.goto("/");
  await seedProject(page, "Resize in place", directory);
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
  await chooseProvider(page);
  const timeline = page.getByRole("log", { name: "Chat timeline" }).first();
  await expect(timeline.getByText("History 0 message 638", { exact: false })).toBeVisible();
  return timeline;
}

async function readAbove(page: Page, timeline: Locator, distance: number) {
  await timeline.hover();
  await page.mouse.wheel(0, -distance);
  await expect(page.getByRole("button", { name: "Latest", exact: true }).first()).toBeVisible();
  // Let the wheel's scroll finish being the reader's own.
  await page.waitForTimeout(600);
}

/** The first message on screen, and where its top stands. */
const reading = (timeline: Locator) =>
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
/** Back at the width it was read at, the message stands where it did, to a pixel or two. */
async function expectBack(
  timeline: Locator,
  before: { id: string | null | undefined; offset: number },
) {
  await expect
    .poll(async () => {
      const now = await reading(timeline);
      return now.id === before.id && Math.abs(now.offset - before.offset) <= 2;
    })
    .toBe(true);
}
const width = (timeline: Locator) => timeline.evaluate((viewport) => viewport.clientWidth);

test("a chat stays on the message being read while its pane is dragged narrower and wider", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-resize-scroll-"));
  try {
    const timeline = await openLongChat(page, directory);
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitem", { name: "Split horizontally" }).click();
    const handle = page.getByRole("separator", { name: "Resize split" });
    await readAbove(page, timeline, 700);
    // A quick drag: the pane's width changes again before the last change's scroll is heard.
    const drag = async (distance: number) => {
      const box = await handle.boundingBox();
      if (!box) throw new Error("Missing split handle");
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + distance, y, { steps: 12 });
      const held = await reading(timeline);
      await page.mouse.up();
      return held;
    };
    const before = await reading(timeline);
    const wide = await width(timeline);

    // Narrower, the message is taller: the part of it that was on screen still is.
    expect((await drag(-250)).id).toBe(before.id);
    expect(await width(timeline)).toBeLessThan(wide - 200);
    await expect.poll(async () => (await reading(timeline)).id).toBe(before.id);

    await drag(250);
    expect(await width(timeline)).toBe(wide);
    await expectBack(timeline, before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a chat stays on the message being read when a split opens and closes beside it", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-split-scroll-"));
  try {
    const timeline = await openLongChat(page, directory);
    await readAbove(page, timeline, 700);
    const before = await reading(timeline);
    const wide = await width(timeline);

    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitem", { name: "Split horizontally" }).click();
    await expect.poll(() => width(timeline)).toBeLessThan(wide - 200);
    await expect.poll(async () => (await reading(timeline)).id).toBe(before.id);

    // The pane moves to another place in the page, which loses its scroll offset.
    await page.getByRole("button", { name: "Close pane" }).last().click();
    await expect.poll(() => width(timeline)).toBe(wide);
    await expectBack(timeline, before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a long reply read partway down stays on that line when its pane changes width", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-line-scroll-"));
  const prose = (from: number, parts: number) =>
    Array.from({ length: parts }, (_, part) => `Part ${from + part}: ${paragraph}`).join("\n\n");
  // Code does not rewrap, so the reply does not shrink evenly: its top, or the share of it above
  // the fold, says nothing about the line on screen.
  const code = ["```ts", ...Array.from({ length: 14 }, (_, line) => `step(${line});`), "```"];
  // An item's own text, with a list nested under it.
  const list = `- Checked: ${Array.from({ length: 14 }, () => paragraph).join(" ")}\n${Array.from({ length: 12 }, (_, at) => `  - step ${at}`).join("\n")}`;
  try {
    const timeline = await openLongChat(
      page,
      directory,
      [prose(1, 8), code.join("\n"), list, prose(9, 24)].join("\n\n"),
    );
    const place = (selector: string) =>
      timeline.evaluate((viewport, selector) => {
        const block = [...viewport.querySelectorAll('[data-message-id="history-0-639"] *')].find(
          (item) => item.matches(selector),
        );
        if (!block) throw new Error(`Missing ${selector}`);
        return Math.round(block.getBoundingClientRect().top - viewport.getBoundingClientRect().top);
      }, selector);
    const toggleSplit = async (open: boolean) => {
      const wide = await width(timeline);
      if (open) {
        await page.getByRole("button", { name: "Pane actions" }).click();
        await page.getByRole("menuitem", { name: "Split horizontally" }).click();
        await expect.poll(() => width(timeline)).toBeLessThan(wide - 200);
      } else {
        await page.getByRole("button", { name: "Close pane" }).last().click();
        await expect.poll(() => width(timeline)).toBeGreaterThan(wide + 200);
      }
    };

    // Partway down the code, with the paragraphs above it off screen.
    await readAbove(page, timeline, 1200);
    await page.mouse.wheel(0, (await place("pre")) + 60);
    await page.waitForTimeout(600);
    const inCode = await place("pre");
    expect(inCode).toBeLessThan(0);
    await expect(page.getByRole("button", { name: "Latest", exact: true })).toBeVisible();
    await toggleSplit(true);
    await expect.poll(async () => Math.abs((await place("pre")) - inCode)).toBeLessThan(3);
    await toggleSplit(false);
    await expect.poll(async () => Math.abs((await place("pre")) - inCode)).toBeLessThan(3);

    // Partway down a paragraph after the code: the same paragraph stays under the top edge.
    const part = () =>
      timeline.evaluate((viewport) => {
        const block = [...viewport.querySelectorAll('[data-message-id="history-0-639"] p')].find(
          (item) => item.textContent.startsWith("Part 12:"),
        );
        if (!block) throw new Error("Missing paragraph");
        const top = viewport.getBoundingClientRect().top;
        const rect = block.getBoundingClientRect();
        return { top: Math.round(rect.top - top), bottom: Math.round(rect.bottom - top) };
      });
    await timeline.hover();
    await page.mouse.wheel(0, (await part()).top + 20);
    await page.waitForTimeout(600);
    const inProse = await part();
    expect(inProse.top).toBeLessThan(0);
    expect(inProse.bottom).toBeGreaterThan(0);
    await toggleSplit(true);
    await expect.poll(async () => (await part()).top).toBeLessThan(0);
    expect((await part()).bottom).toBeGreaterThan(0);
    await toggleSplit(false);
    await expect.poll(async () => Math.abs((await part()).top - inProse.top)).toBeLessThan(3);

    // On the first line of a list item's own text: the item is the place, not the list under it.
    const item = () =>
      timeline.evaluate((viewport) => {
        const nested = viewport.querySelector('[data-message-id="history-0-639"] li ul');
        const block = nested?.parentElement;
        if (!nested || !block) throw new Error("Missing list item");
        const top = viewport.getBoundingClientRect().top;
        return {
          top: Math.round(block.getBoundingClientRect().top - top),
          nested: Math.round(nested.getBoundingClientRect().top - top),
        };
      });
    await timeline.hover();
    await page.mouse.wheel(0, (await item()).top + 20);
    await page.waitForTimeout(600);
    const inItem = await item();
    expect(inItem.top).toBeLessThan(0);
    expect(inItem.nested).toBeGreaterThan(0);
    await toggleSplit(true);
    // Its text wraps to twice the lines: held by the list under it, the first would be far above.
    await expect.poll(async () => (await item()).top).toBeGreaterThan(-80);
    expect((await item()).top).toBeLessThan(0);
    await toggleSplit(false);
    await expect.poll(async () => Math.abs((await item()).top - inItem.top)).toBeLessThan(3);

    // On the last line of that text: the long list under it is no part of what was read.
    await timeline.hover();
    await page.mouse.wheel(0, (await item()).nested - 12);
    await page.waitForTimeout(600);
    const atEnd = await item();
    expect(atEnd.nested).toBeGreaterThan(0);
    expect(atEnd.nested).toBeLessThan(24);
    await toggleSplit(true);
    // That line stays cut where it was, though the text before it wrapped to more lines.
    await expect.poll(async () => Math.abs((await item()).nested - atEnd.nested)).toBeLessThan(3);
    await toggleSplit(false);
    await expect.poll(async () => Math.abs((await item()).nested - atEnd.nested)).toBeLessThan(3);
    // Opened and closed again and again, it does not creep: each hold starts from the place read.
    for (let round = 0; round < 4; round++) {
      await toggleSplit(true);
      await page.waitForTimeout(700);
      expect(Math.abs((await item()).nested - atEnd.nested)).toBeLessThan(2);
      await toggleSplit(false);
      await page.waitForTimeout(700);
      expect(Math.abs((await item()).nested - atEnd.nested)).toBeLessThan(2);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
