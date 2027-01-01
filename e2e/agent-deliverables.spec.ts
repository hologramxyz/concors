import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("saved agent files download in one press, and an HTML page runs in the reply and opens with working scripts in a tab, after source removal", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-deliverables-"));
  const archive = Buffer.from("Prototype archive fixture");
  const demo = `<!doctype html><html><head>
    <meta http-equiv="refresh" content="3600">
    <style>h1 {
      color: rgb(12, 34, 56);
      background-image: url("https://preview-assets.example/background.png");
    }</style>
    </head>
    <body><h1>Pricing prototype ✓</h1>
    <a href="https://preview-assets.example/next">Details</a>
    <iframe src="https://preview-assets.example/embed"></iframe>
    <img alt="External image" src="https://preview-assets.example/logo.png">
    <img alt="Embedded image" width="10" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">
    <form><input aria-label="Example field"><button>Try the demo</button></form><output></output>
    <script>
      document.body.append("Script ran");
      document.body.append(" Peers " + typeof RTCPeerConnection);
      document.querySelector('form').onsubmit = (event) => {
        event.preventDefault();
        try { parent.document.body; } catch { document.querySelector('output').value = 'Demo worked in isolation'; }
      };
    </script></body></html>`;
  const requests: string[] = [];
  await page.context().route("https://preview-assets.example/**", async (route) => {
    requests.push(route.request().url());
    await route.abort();
  });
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
    await expect(log.getByRole("button", { name: "Open Try the demo" })).toBeVisible();

    await Promise.all(["prototype.zip", "demo.html"].map((file) => rm(join(directory, file))));
    await page.reload();

    // Concors cannot show an archive, so its chip saves it in one press, with no dialog between.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      log.getByRole("button", { name: "Download prototype.zip" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("prototype.zip");
    expect(await readFile(await download.path())).toEqual(archive);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The page already runs in the reply, from the saved file.
    const inline = log.frameLocator('iframe[title="Try the demo"]');
    await expect(
      inline
        .frameLocator('iframe[title="Interactive demo"]')
        .getByRole("heading", { name: "Pricing prototype ✓" }),
    ).toBeVisible();
    await expect(log.getByRole("status")).toContainText("tried to load files from the internet");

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

    // One click opens the demo in a tab of the project, with no dialog and no browser window.
    await log.getByRole("button", { name: "Open Try the demo" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(popups).toBe(0);
    const tab = page.getByRole("region", { name: "Page demo.html" });
    await expect(page.getByRole("button", { name: "demo.html", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(tab.getByRole("button", { name: "Open in browser" })).toBeVisible();
    await expect(tab.getByRole("button", { name: "Download demo.html" })).toBeVisible();
    // The page runs from the saved file: its scripts work, and nothing reaches the network.
    const verifyPreview = async (framed: boolean) => {
      await expect(tab.getByText("Static preview")).toHaveCount(0);
      await expect(tab.locator("iframe")).toHaveAttribute("sandbox", "allow-scripts allow-forms");
      await expect(tab.locator("iframe")).toHaveAttribute("referrerpolicy", "no-referrer");
      const outer = tab.frameLocator('iframe[title="demo.html"]');
      const frame = framed ? outer.frameLocator('iframe[title="Interactive demo"]') : outer;
      const heading = frame.getByRole("heading", { name: "Pricing prototype ✓" });
      await expect(heading).toHaveCSS("color", "rgb(12, 34, 56)");
      await expect(frame.getByText("Script ran")).toBeVisible();
      await expect(frame.getByText("Peers undefined")).toBeVisible();
      // The page asked for a picture from the internet; the tab says why it is missing.
      await expect(tab.getByRole("status")).toContainText("tried to load files from the internet");
      await frame.getByRole("button", { name: "Try the demo" }).click();
      await expect(frame.getByText("Demo worked in isolation")).toBeVisible();
      const image = frame.getByRole("img", { name: "Embedded image" });
      await expect(image).toHaveJSProperty("naturalWidth", 1);
      // A link out of the page does nothing: the page stays, and nothing is requested.
      await frame.getByText("Details").click();
      await expect(heading).toBeVisible();
      expect(requests).toEqual([]);
      expect(popups).toBe(0);
    };
    await verifyPreview(true);

    // The browser gets the same page, in a sandbox of its own.
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      tab.getByRole("button", { name: "Open in browser" }).click(),
    ]);
    const browserFrame = popup.frameLocator('iframe[title="Interactive demo"]');
    await expect(browserFrame.getByRole("heading", { name: "Pricing prototype ✓" })).toBeVisible();
    await browserFrame.getByRole("button", { name: "Try the demo" }).click();
    await expect(browserFrame.getByText("Demo worked in isolation")).toBeVisible();
    expect(requests).toEqual([]);
    await popup.close();

    // The tab's Download saves the page, and closing the tab returns to the chat.
    const [tabDownload] = await Promise.all([
      page.waitForEvent("download"),
      tab.getByRole("button", { name: "Download demo.html" }).click(),
    ]);
    expect(await readFile(await tabDownload.path(), "utf8")).toBe(demo);
    await page.getByRole("button", { name: "Close demo.html page" }).click();
    await expect(tab).toHaveCount(0);
    await expect(log.getByRole("button", { name: "Open Try the demo" })).toBeVisible();

    // Exercise the desktop delivery path too. Stand in for the native host, returning
    // exactly the document and policy the app hands to mcp_app_open.
    popups = 0;
    let served: { html: string; csp: string } | undefined;
    await page.exposeFunction("holdPreview", (document: { html: string; csp: string }) => {
      served = document;
      return "preview";
    });
    await page.route("http://mcpapp.localhost/preview", (route) => {
      if (!served) return route.abort();
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: { "Content-Security-Policy": served.csp },
        body: served.html,
      });
    });
    await page.evaluate(() => {
      const host = window as unknown as Record<string, unknown>;
      const hold = host["holdPreview"] as (args: unknown) => Promise<string>;
      host["isTauri"] = true;
      host["__TAURI_INTERNALS__"] = {
        invoke: async (command: string, args: unknown) => {
          if (command === "mcp_app_open") return hold(args);
          if (command === "mcp_app_close") host["previewClosed"] = true;
        },
        convertFileSrc: (id: string, scheme: string) => `http://${scheme}.localhost/${id}`,
      };
    });
    await log.getByRole("button", { name: "Open Try the demo" }).click();
    await expect(tab.locator("iframe")).toHaveAttribute("src", "http://mcpapp.localhost/preview");
    await verifyPreview(false);
    expect(served?.csp).toContain("default-src 'none'");
    expect(served?.csp).toContain("script-src 'unsafe-inline'");
    expect(served?.csp).not.toMatch(/connect-src|https?:/);
    await page.getByRole("button", { name: "Close demo.html page" }).click();
    await page.waitForFunction(() => Reflect.get(window, "previewClosed") === true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
