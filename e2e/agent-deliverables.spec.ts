import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("saved agent links download, and open a read-only HTML preview in a tab, after source removal", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-deliverables-"));
  const archive = Buffer.from("PK\x03\x04\x00Prototype archive fixture");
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
    await expect(log.getByRole("button", { name: "Try the demo" })).toBeVisible();

    await Promise.all(["prototype.zip", "demo.html"].map((file) => rm(join(directory, file))));
    await page.reload();

    // The chat has no view of an archive, so its link downloads it, with no dialog on the way.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      log.getByRole("button", { name: "Download prototype" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("prototype.zip");
    expect(await readFile(await download.path())).toEqual(archive);
    await expect(page.getByRole("dialog")).toHaveCount(0);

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
    await log.getByRole("button", { name: "Try the demo" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(popups).toBe(0);
    const tab = page.getByRole("region", { name: "Page demo.html" });
    await expect(page.getByRole("button", { name: "demo.html", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(tab.getByRole("button", { name: "Open in browser" })).toBeVisible();
    await expect(tab.getByRole("button", { name: "Download demo.html" })).toBeVisible();
    const verifyPreview = async () => {
      await expect(tab.getByText("Static preview")).toBeVisible();
      await expect(tab.locator("iframe")).toHaveAttribute("sandbox", "");
      await expect(tab.locator("iframe")).toHaveAttribute("referrerpolicy", "no-referrer");
      const frame = tab.frameLocator('iframe[title="demo.html"]');
      const heading = frame.getByRole("heading", { name: "Pricing prototype ✓" });
      await expect(heading).toHaveCSS("color", "rgb(12, 34, 56)");
      await frame.getByText("Details").click();
      await expect(heading).toBeVisible();
      await expect(frame.getByRole("link")).toHaveCount(0);
      await expect(
        frame.locator('script, form, input, iframe, meta[http-equiv="refresh"]'),
      ).toHaveCount(0);
      const image = frame.getByRole("img", { name: "Embedded image" });
      await expect(image).toHaveJSProperty("naturalWidth", 1);
      await expect(image).toHaveAttribute("width", "10");
      await expect(frame.locator('[src^="http"]')).toHaveCount(0);
      await expect(frame.getByText("Script ran")).toHaveCount(0);
      expect(requests).toEqual([]);
      expect(popups).toBe(0);
    };
    await verifyPreview();

    // Running the demo requires an explicit browser action and stays in a separate sandbox.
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
    await expect(log.getByRole("button", { name: "Try the demo" })).toBeVisible();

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
    await log.getByRole("button", { name: "Try the demo" }).click();
    await expect(tab.locator("iframe")).toHaveAttribute("src", "http://mcpapp.localhost/preview");
    await verifyPreview();
    expect(served?.csp).toContain("default-src 'none'");
    expect(served?.csp).not.toContain("script-src 'unsafe-inline'");
    await page.getByRole("button", { name: "Close demo.html page" }).click();
    await page.waitForFunction(() => Reflect.get(window, "previewClosed") === true);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

for (const [screen, viewport] of [
  ["desktop", { width: 1360, height: 850 }],
  ["phone", { width: 390, height: 844 }],
] as const)
  // `untyped` is a reply kept before its files' types were: the app tells an image from its bytes.
  for (const untyped of [false, true])
    test(`a shared image opens itself and other files download on ${screen}${untyped ? ", kept without types" : ""}`, async ({
      page,
    }) => {
      const directory = await mkdtemp(join(tmpdir(), "concors-shared-image-"));
      const archive = Buffer.from("PK\x03\x04\x00Archive fixture");
      if (untyped)
        await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
          const server = socket.connectToServer();
          server.onMessage((raw) =>
            socket.send(String(raw).replaceAll('"image/png"', '"application/octet-stream"')),
          );
        });
      try {
        await signedIn(page);
        await page.goto("/");
        const poster = await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = 900;
          canvas.height = 1200;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("No 2D canvas");
          const sky = context.createLinearGradient(0, 0, 0, 1200);
          sky.addColorStop(0, "#f6b26b");
          sky.addColorStop(1, "#2f5d50");
          context.fillStyle = sky;
          context.fillRect(0, 0, 900, 1200);
          context.fillStyle = "#16352d";
          context.beginPath();
          context.moveTo(0, 900);
          context.lineTo(320, 480);
          context.lineTo(560, 800);
          context.lineTo(700, 620);
          context.lineTo(900, 900);
          context.lineTo(900, 1200);
          context.lineTo(0, 1200);
          context.fill();
          context.fillStyle = "#ffffff";
          context.font = "bold 110px sans-serif";
          context.fillText("Trail Day", 190, 260);
          return canvas.toDataURL("image/png").replace(/^.*,/, "");
        });
        const files = {
          "trail-poster.png": Buffer.from(poster, "base64"),
          "notes.md": Buffer.from("# Trail notes\n"),
          "assets.zip": archive,
        };
        for (const [name, bytes] of Object.entries(files))
          await writeFile(join(directory, name), bytes);
        await seedProject(page, "Shared image", directory);
        await page.getByRole("button", { name: "New tab options", exact: true }).click();
        await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
        await chooseProvider(page);
        await page
          .getByRole("textbox", { name: "Message Codex" })
          .fill("Share the poster and archive");
        await page.getByRole("button", { name: "Send message", exact: true }).click();
        const log = page.getByRole("log");
        const link = log.getByRole("button", { name: "trail-poster.png", exact: true });
        await expect(link).toBeVisible();
        await Promise.all(Object.keys(files).map((name) => rm(join(directory, name))));
        await page.reload();
        await page.setViewportSize(viewport);
        if (screen === "phone")
          await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();

        await link.click();
        const viewer = page.getByRole("dialog", { name: "trail-poster.png" });
        const image = viewer.getByRole("img", { name: "trail-poster.png" });
        await expect(image).toBeVisible();
        await expect(image).toHaveJSProperty("naturalWidth", 900);
        await expect(
          viewer.getByRole("button", { name: "Download trail-poster.png" }),
        ).toBeVisible();
        await page.screenshot({ path: test.info().outputPath(`shared-image-${screen}.png`) });
        await viewer.getByRole("button", { name: "Close image" }).click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(link).toBeFocused();

        const [download] = await Promise.all([
          page.waitForEvent("download"),
          log.getByRole("button", { name: "assets.zip", exact: true }).click(),
        ]);
        expect(download.suggestedFilename()).toBe("assets.zip");
        expect(await readFile(await download.path())).toEqual(archive);
        await expect(
          log.getByRole("status").filter({ hasText: "Saved to Downloads" }),
        ).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);

        await log.getByRole("button", { name: "notes.md", exact: true }).click();
        await expect(
          page
            .getByRole("dialog", { name: "notes.md" })
            .getByRole("heading", { name: "Trail notes" }),
        ).toBeVisible();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
