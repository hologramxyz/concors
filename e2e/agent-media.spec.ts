import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

const fixtures = join(import.meta.dirname, "fixtures");
const report = `<!doctype html><html><head><style>
  body { margin: 0; padding: 20px; font: 14px system-ui; color: #111; background: #fff; }
  h1 { font-size: 18px; margin: 0 0 12px; }
  .bars { display: flex; align-items: flex-end; gap: 10px; height: 110px; }
  .bars i { flex: 1; background: #2b59c3; border-radius: 4px 4px 0 0; }
  button { margin-top: 14px; padding: 6px 12px; }
</style></head><body><h1>Launch report</h1>
<div class="bars"><i style="height:40%"></i><i style="height:65%"></i><i style="height:55%"></i><i style="height:90%"></i></div>
<button>Show week 2</button><output></output>
<script>document.querySelector("button").onclick = () => { document.querySelector("output").value = " Week 2: 1,284 sign-ups"; };</script>
</body></html>`;
const numbers = `<!doctype html><html><body><h1>Numbers</h1></body></html>`;

test("a page, a picture and a video an agent made show in its reply, on a computer and a phone", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-media-"));
  const shots = process.env["CONCORS_E2E_SCREENS"];
  const shot = async (name: string) => {
    if (shots) await page.screenshot({ path: join(shots, `${name}.png`) });
  };
  try {
    await writeFile(join(directory, "report.html"), report);
    await writeFile(join(directory, "numbers.html"), numbers);
    await writeFile(join(directory, "field-kit.zip"), Buffer.from("Field kit archive fixture"));
    await copyFile(join(fixtures, "poster.png"), join(directory, "poster.png"));
    await copyFile(join(fixtures, "clip.webm"), join(directory, "clip.webm"));
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Launch media", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const log = page.getByRole("log");
    await page.getByRole("textbox", { name: "Message Codex" }).fill("media-reply-missing");
    await page.getByRole("button", { name: "Send message", exact: true }).click();

    // The first page runs in the reply, and its own scripts work there.
    const frame = log
      .frameLocator('iframe[title="Launch report"]')
      .frameLocator('iframe[title="Interactive demo"]');
    await expect(frame.getByRole("heading", { name: "Launch report" })).toBeVisible();

    // The picture and the video are there to look at, not links to them.
    const picture = log.getByRole("button", { name: "Open Launch poster" });
    await expect(picture.getByRole("img")).toHaveJSProperty("naturalWidth", 640);
    const video = log.locator('video[aria-label="clip.webm"]');
    await expect(video).toHaveJSProperty("controls", true);
    await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.videoWidth)).toBe(480);

    // Scrolling up by hand stops the chat following its newest message.
    // The pointer stays off the media: a wheel over the page's frame scrolls the page, not the chat.
    await log.hover({ position: { x: 8, y: 8 } });
    await page.mouse.wheel(0, -4000);
    await frame.getByRole("button", { name: "Show week 2" }).click();
    await expect(frame.getByText("Week 2: 1,284 sign-ups")).toBeVisible();

    // A second page is a row that opens on demand, so a reply never runs several pages at once.
    await expect(log.locator("[data-inline-page=row]")).toContainText("Numbers");
    await expect(log.locator("iframe")).toHaveCount(1);
    // A file that was never written says so beside its words.
    await expect(log.getByText("Attachment unavailable")).toBeVisible();
    await expect(log.getByRole("link")).toHaveCount(0);
    // The page is the widest thing in the reply; the picture and the video share a reading size.
    const widths = await Promise.all(
      [log.locator("[data-inline-page=live]"), picture, video].map(async (media) => {
        const box = await media.boundingBox();
        if (!box) throw new Error("Media did not render");
        return box.width;
      }),
    );
    expect(widths[0]).toBeGreaterThan(widths[1] ?? Infinity);
    expect(widths[1]).toBe(widths[2]);
    await shot("agent-media-desktop-light");
    await video.scrollIntoViewIfNeeded();
    await shot("agent-media-desktop-light-2");
    await log.locator("[data-inline-page=live]").scrollIntoViewIfNeeded();
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("agent-media-desktop-dark");
    await page.emulateMedia({ colorScheme: "light" });

    // The archive saves in one press.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      log.getByRole("button", { name: "Download field-kit.zip" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("field-kit.zip");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The video plays where it is.
    await video.evaluate((node: HTMLVideoElement) => {
      node.muted = true;
      return node.play();
    });
    await expect
      .poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime))
      .toBeGreaterThan(0);
    await video.evaluate((node: HTMLVideoElement) => node.pause());

    // The picture opens in the image viewer.
    await picture.click();
    await expect(page.getByRole("dialog", { name: "Launch poster" })).toBeVisible();
    await shot("agent-media-image-viewer");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // A page opens beside the chat it was sent in, which stays open and half as wide.
    const livePages = log.locator("[data-inline-page=live]");
    const rowPages = log.locator("[data-inline-page=row]");
    const lives = await livePages.count();
    const rows = await rowPages.count();
    const chatWidth = async () => (await log.boundingBox())?.width ?? 0;
    const alone = await chatWidth();
    await livePages
      .first()
      .getByRole("button", { name: /^Open / })
      .click();
    const beside = page.getByRole("complementary", { name: "Page report.html" });
    await expect(beside).toBeVisible();
    await expect(
      beside
        .frameLocator("iframe")
        .frameLocator('iframe[title="Interactive demo"]')
        .getByRole("heading", { name: "Launch report" }),
    ).toBeVisible();
    await expect(log).toBeVisible();
    await expect.poll(chatWidth).toBeLessThan(alone * 0.6);
    // Beside the chat, the page is not also run in the reply: its card is what is left there.
    await expect(livePages).toHaveCount(lives - 1);
    await expect(rowPages).toHaveCount(rows + 1);
    await shot("agent-media-page-beside");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("agent-media-page-beside-dark");
    await page.emulateMedia({ colorScheme: "light" });

    // Escape pressed in the page itself still closes it, and focus goes back to its Open button,
    // which a click alone does not focus in the Mac app.
    const opener = log.getByRole("button", { name: /^Open / }).first();
    const inside = beside.frameLocator("iframe").frameLocator('iframe[title="Interactive demo"]');
    await inside.getByRole("heading", { name: "Launch report" }).click();
    await page.keyboard.press("Escape");
    await expect(beside).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    await opener.blur();
    await page.getByRole("button", { name: "Close page" }).click();
    await expect(beside).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    await expect(beside).toBeVisible();

    // Another page takes its place, and the first runs in the reply again.
    await log.getByRole("button", { name: "Open Numbers" }).click();
    await expect(page.getByRole("complementary", { name: "Page numbers.html" })).toBeVisible();
    await expect(beside).toHaveCount(0);
    await expect(livePages).toHaveCount(lives);

    // In a pane too narrow for both, the page covers its chat until it is closed.
    await page.setViewportSize({ width: 900, height: 800 });
    const covering = page.getByRole("complementary", { name: "Page numbers.html" });
    await expect
      .poll(async () => {
        const [panel, chat] = await Promise.all([
          covering.boundingBox(),
          page.locator(".chat-with-sub-agent").boundingBox(),
        ]);
        return panel && chat ? chat.width - panel.width : Infinity;
      })
      .toBeLessThanOrEqual(1);
    await shot("agent-media-page-covering");
    await page.setViewportSize({ width: 1360, height: 850 });

    // Escape closes it straight after Open, and gives the chat its width back.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("complementary", { name: /^Page / })).toHaveCount(0);
    await expect.poll(chatWidth).toBe(alone);

    // On a phone nothing is wider than the message.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    // Sidebar width animates after the click; visibility does not mean layout has settled.
    await expect
      .poll(async () => {
        const composer = await page.getByRole("textbox", { name: "Message Codex" }).boundingBox();
        return composer ? composer.x + composer.width : Infinity;
      })
      .toBeLessThanOrEqual(390);
    for (const media of [
      log.locator("[data-inline-page=live]"),
      picture,
      video,
      log.locator("[data-inline-page=row]"),
    ]) {
      await media.scrollIntoViewIfNeeded();
      const box = await media.boundingBox();
      if (!box) throw new Error("Media did not render");
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(box.width).toBeGreaterThan(280);
    }
    await log.hover({ position: { x: 8, y: 8 } });
    await page.mouse.wheel(0, -4000);
    await shot("agent-media-phone-light");
    await video.scrollIntoViewIfNeeded();
    await shot("agent-media-phone-light-2");
    await page.mouse.wheel(0, -4000);
    await page.emulateMedia({ colorScheme: "dark" });
    await shot("agent-media-phone-dark");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
