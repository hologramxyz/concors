import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { mockChatHistory } from "./support/chat-history.ts";
import { chooseProvider } from "./support/agents.ts";

const paragraph =
  "reviewed the release notes, fixed the broken links and tightened the upgrade section so it reads in one pass.";

test("a chat stays on the message being read while its pane is dragged narrower and wider", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-resize-scroll-"));
  // Replies of several paragraphs: every one above the reader rewraps when the pane's width does.
  await mockChatHistory(page, undefined, (item) =>
    item.position % 2
      ? {
          ...item,
          kind: "assistant",
          title: "Codex",
          text: Array.from({ length: 6 }, (_, part) => `Part ${part + 1}: ${paragraph}`).join(
            "\n\n",
          ),
        }
      : { ...item, text: `${item.text}: please check the release notes and the upgrade section.` },
  );
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Resize in place", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const timeline = page.getByRole("log", { name: "Chat timeline" }).first();
    await expect(timeline.getByText("History 0 message 638", { exact: false })).toBeVisible();
    await page.getByRole("button", { name: "Pane actions" }).click();
    await page.getByRole("menuitem", { name: "Split horizontally" }).click();
    const handle = page.getByRole("separator", { name: "Resize split" });
    await timeline.hover();
    await page.mouse.wheel(0, -700);
    await expect(page.getByRole("button", { name: "Latest", exact: true })).toBeVisible();
    // Let the wheel's scroll finish being the reader's own.
    await page.waitForTimeout(600);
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
    const width = () => timeline.evaluate((viewport) => viewport.clientWidth);
    // A quick drag: the pane's width changes again before the last change's scroll is heard.
    const drag = async (distance: number) => {
      const box = await handle.boundingBox();
      if (!box) throw new Error("Missing split handle");
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + distance, y, { steps: 12 });
      const held = await reading();
      await page.mouse.up();
      return held;
    };
    const before = await reading();
    const wide = await width();

    expect(await drag(-250)).toEqual(before);
    expect(await width()).toBeLessThan(wide - 200);
    await expect.poll(reading).toEqual(before);

    expect(await drag(250)).toEqual(before);
    expect(await width()).toBe(wide);
    await expect.poll(reading).toEqual(before);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
