import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("saved agent links download and open an isolated interactive demo after source removal", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-deliverables-"));
  const archive = Buffer.from("Prototype archive fixture");
  const demo = `<!doctype html><h1>Pricing prototype</h1><form><button>Try the demo</button></form><output></output>
    <script>
      document.querySelector('form').onsubmit = (event) => {
        event.preventDefault();
        try { parent.document.body; } catch { document.querySelector('output').value = 'Demo worked in isolation'; }
      };
    </script>`;
  try {
    await writeFile(join(directory, "prototype.zip"), archive);
    await writeFile(join(directory, "demo.html"), demo);
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Saved deliverables", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const log = page.getByRole("log");
    await page
      .getByRole("textbox", { name: "Message Codex" })
      .fill("Publish the demo and download");
    await page.getByRole("button", { name: "Send message", exact: true }).click();
    await expect(log.getByRole("button", { name: "Try the demo" })).toBeVisible();

    await Promise.all(["prototype.zip", "demo.html"].map((file) => rm(join(directory, file))));
    await page.reload();

    await log.getByRole("button", { name: "Download prototype" }).click();
    const dialog = page.getByRole("dialog", { name: "prototype.zip" });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      dialog.getByRole("button", { name: "Download prototype.zip" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("prototype.zip");
    expect(await readFile(await download.path())).toEqual(archive);
    await dialog.getByRole("button", { name: "Close attachment" }).click();

    // The demo's own download sits beside it, and downloads without opening the demo.
    let popups = 0;
    page.on("popup", () => popups++);
    const [demoDownload] = await Promise.all([
      page.waitForEvent("download"),
      log.getByRole("button", { name: "Download demo.html" }).click(),
    ]);
    expect(demoDownload.suggestedFilename()).toBe("demo.html");
    expect(await readFile(await demoDownload.path(), "utf8")).toBe(demo);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(popups).toBe(0);

    // One click opens the demo itself, with no dialog in between.
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      log.getByRole("button", { name: "Try the demo" }).click(),
    ]);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const frame = popup.frameLocator('iframe[title="Interactive demo"]');
    await expect(frame.getByRole("heading", { name: "Pricing prototype" })).toBeVisible();
    await frame.getByRole("button", { name: "Try the demo" }).click();
    await expect(frame.getByText("Demo worked in isolation")).toBeVisible();
    await popup.screenshot({ path: test.info().outputPath("interactive-demo.png") });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
