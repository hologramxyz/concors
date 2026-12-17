import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("documents dropped on the composer attach and are sent with the message", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-composer-drop-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Composer drop", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composer).toBeEnabled();
    const form = page.locator("form").filter({ has: composer });
    const files = await page.evaluateHandle(() => {
      const transfer = new DataTransfer();
      transfer.items.add(
        new File(["%PDF-1.4\n% fixture\n"], "spec.pdf", { type: "application/pdf" }),
      );
      transfer.items.add(new File(["Meeting notes"], "notes.md", { type: "text/markdown" }));
      return transfer;
    });

    await composer.dispatchEvent("dragenter", { dataTransfer: files });
    await composer.dispatchEvent("dragover", { dataTransfer: files });
    await expect(form).toHaveAttribute("data-dropping", "true");
    const hint = page.getByText("Drop files to attach", { exact: true });
    await expect(hint).toBeVisible();
    await composer.dispatchEvent("drop", { dataTransfer: files });
    await expect(form).not.toHaveAttribute("data-dropping");
    await expect(page.getByRole("button", { name: "Remove spec.pdf", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove notes.md", exact: true })).toBeVisible();

    // Leaving without dropping clears the highlight.
    await composer.dispatchEvent("dragenter", { dataTransfer: files });
    await expect(form).toHaveAttribute("data-dropping", "true");
    await composer.dispatchEvent("dragleave", { dataTransfer: files });
    await expect(form).not.toHaveAttribute("data-dropping");

    await composer.dispatchEvent("dragenter", { dataTransfer: files });
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    await composer.dispatchEvent("dragenter", { dataTransfer: files });
    await expect(hint).toBeVisible();

    // A file dropped outside the chat is refused instead of opening in the window.
    const elsewhere = await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(["x"], "stray.txt", { type: "text/plain" }));
      const over = new DragEvent("dragover", {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
      });
      const drop = new DragEvent("drop", {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(over);
      document.body.dispatchEvent(drop);
      return {
        over: over.defaultPrevented,
        effect: transfer.dropEffect,
        drop: drop.defaultPrevented,
      };
    });
    await expect(hint).toHaveCount(0);
    expect(elsewhere).toEqual({ over: true, effect: "none", drop: true });
    await expect(page.getByRole("button", { name: "Remove stray.txt" })).toHaveCount(0);

    await composer.fill("Summarise these");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    const log = page.getByRole("log");
    await expect(log.getByRole("button", { name: "spec.pdf", exact: true })).toBeVisible();
    await log.getByRole("button", { name: "notes.md", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("Meeting notes");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a chat takes files dropped anywhere on its pane, and only that chat", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-chat-drop-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Chat drop", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composers = page.getByRole("textbox", { name: "Message Codex" });
    await expect(composers).toBeEnabled();
    await page
      .locator("[data-pane-id]")
      .filter({ has: composers })
      .getByRole("button", { name: "Pane actions" })
      .click();
    await page.getByRole("menuitem", { name: "Split horizontally" }).click();
    // Two chats side by side; the first tab's pane stays mounted out of sight.
    const panes = page.locator("[data-pane-id]").filter({ visible: true, has: composers });
    await expect(panes).toHaveCount(2);
    const [left, right] = [panes.first(), panes.last()];
    for (const pane of [left, right])
      await expect(pane.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();

    const hint = page.getByText("Drop files to attach", { exact: true });
    // Ask Chromium to drag a disk file over the title. Releasing as soon as
    // the hint appears must still hit the title underneath it, with no extra motion.
    const diskFile = join(directory, "quick.txt");
    await writeFile(diskFile, "Quick release");
    const title = left.getByRole("button", { name: "Pane actions" });
    const bounds = await title.boundingBox();
    if (!bounds) throw new Error("Missing pane title");
    const drag = {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
      data: { items: [], files: [diskFile], dragOperationsMask: 1 },
    };
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchDragEvent", { type: "dragEnter", ...drag });
    await expect(hint).toBeVisible();
    await expect(hint).toHaveCSS("pointer-events", "none");
    await session.send("Input.dispatchDragEvent", { type: "drop", ...drag });
    await session.detach();
    await expect(hint).toHaveCount(0);
    await expect(left.getByRole("button", { name: "Remove quick.txt" })).toBeVisible();
    await expect(right.getByRole("button", { name: "Remove quick.txt" })).toHaveCount(0);
    expect(page.context().pages()).toHaveLength(1);

    // The messages, then the title bar: everything the pane shows takes the file.
    for (const [pane, other, place, name] of [
      [left, right, left.getByRole("log", { name: "Chat timeline" }), "timeline.md"],
      [right, left, right.getByRole("button", { name: "Pane actions" }), "title.md"],
    ] as const) {
      const files = await page.evaluateHandle((name) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(["Meeting notes"], name, { type: "text/markdown" }));
        return transfer;
      }, name);
      await place.dispatchEvent("dragenter", { dataTransfer: files });
      await expect(hint).toHaveCount(1);
      // The hint covers the whole of this chat and stops at its edge.
      expect(await hint.boundingBox()).toEqual(await pane.boundingBox());
      await place.dispatchEvent("dragover", { dataTransfer: files });
      await place.dispatchEvent("drop", { dataTransfer: files });
      await expect(hint).toHaveCount(0);
      const attached = { name: `Remove ${name}`, exact: true };
      await expect(pane.getByRole("button", attached)).toBeVisible();
      await expect(other.getByRole("button", attached)).toHaveCount(0);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
