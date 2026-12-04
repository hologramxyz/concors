import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test, expect, type Page } from "@playwright/test";

// The phone shell has no way into the bot dialog on this branch, so the dialog is served from a
// test-only page (e2e/harness/bot-dialog-phone.tsx) by a Vite dev server with the desktop's own
// config, on a free port, and checked at an iPhone's size.
const desktop = fileURLToPath(new URL("../apps/desktop/", import.meta.url));
const harness = fileURLToPath(new URL("./harness/bot-dialog-phone.tsx", import.meta.url));

interface ViteServer {
  close(): Promise<void>;
  resolvedUrls: { local: string[] } | null;
}
let server: ViteServer;
let origin = "";

test.beforeAll(async () => {
  const vitePath = createRequire(`${desktop}package.json`).resolve("vite");
  const vite = (await import(pathToFileURL(vitePath).href)) as {
    createServer(config: object): Promise<ViteServer & { listen(): Promise<ViteServer> }>;
  };
  const created = await vite.createServer({
    configFile: `${desktop}vite.config.ts`,
    root: desktop,
    logLevel: "error",
    server: { port: 0, strictPort: false, host: "127.0.0.1", hmr: false },
  });
  server = await created.listen();
  origin = (server.resolvedUrls?.local[0] ?? "").replace(/\/$/, "");
});

test.afterAll(async () => {
  await server?.close();
});

async function openHarness(page: Page) {
  // React's refresh preamble, as Vite's index.html transform would add it.
  await page.route(`${origin}/bot-dialog-phone`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><head><meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<script type="module">
import RefreshRuntime from "/@react-refresh";
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;
window.__vite_plugin_react_preamble_installed__ = true;
</script></head><body><div id="root"></div>
<script type="module" src="/@fs${harness}"></script></body></html>`,
    }),
  );
  await page.goto(`${origin}/bot-dialog-phone`);
}

test.use({
  viewport: { width: 390, height: 664 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  reducedMotion: "reduce",
});

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test(`on a phone the bot dialog is a sheet with the preview and name on top (${scheme})`, async ({
      page,
    }) => {
      test.setTimeout(60000);
      await openHarness(page);
      const dialog = page.getByRole("dialog", { name: "New bot" });
      await expect(dialog).toHaveAttribute("data-mobile-drawer", "true");
      const nameField = dialog.getByRole("textbox", { name: "Name", exact: true });
      await expect(nameField).toBeFocused();
      const create = dialog.getByRole("button", { name: "Create", exact: true });
      await expect(create).toBeInViewport();

      // Every choice is at least 44pt each way.
      for (const group of ["Body", "Color", "Material", "Face"]) {
        const sizes = await dialog
          .getByRole("radiogroup", { name: group, exact: true })
          .locator("label")
          .evaluateAll((labels) =>
            labels.map((label) => {
              const box = label.getBoundingClientRect();
              return Math.min(box.width, box.height);
            }),
          );
        expect(Math.min(...sizes), group).toBeGreaterThanOrEqual(44);
      }
      // The role choices and the main button too.
      for (const button of await dialog.locator('[data-slot="button"]').all()) {
        const box = await button.boundingBox();
        expect(box && Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      // Nothing is wider than the sheet, and the footer clears the home indicator.
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const footer = dialog.locator('[data-slot="dialog-footer"]');
      expect(
        await footer.evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingBottom)),
      ).toBeGreaterThanOrEqual(34);
      // Role and the four groups scroll under the preview and name.
      const scroll = dialog.locator("[data-bot-dialog-scroll]");
      expect(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await expect(scroll.getByRole("textbox", { name: "Role", exact: true })).toBeAttached();
      await expect(scroll.locator("[data-bot-preview]")).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath(`phone-sheet-top-${scheme}.png`) });

      const preview = dialog.locator("[data-bot-preview]");
      const before = await preview.boundingBox();
      await dialog
        .getByRole("radiogroup", { name: "Color", exact: true })
        .locator("label")
        .nth(4)
        .tap();
      await expect(preview).toHaveCSS("color", "rgb(51, 106, 255)");
      await scroll.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      await dialog
        .getByRole("radiogroup", { name: "Face", exact: true })
        .locator("label")
        .last()
        .tap();
      await expect(preview).toHaveAttribute("data-face", "face-starry");
      // The preview and name stay put while the rest scrolls.
      expect(await preview.boundingBox()).toEqual(before);
      await expect(nameField).toBeInViewport();
      await page.screenshot({ path: test.info().outputPath(`phone-sheet-scrolled-${scheme}.png`) });

      // A focused field in the scrolling part is brought into view.
      await scroll.getByRole("textbox", { name: "Role", exact: true }).focus();
      await expect(scroll.getByRole("textbox", { name: "Role", exact: true })).toBeInViewport();
      await nameField.fill("Pocket");
      await dialog.getByRole("group", { name: "Role choices" }).getByText("Writer").tap();
      await create.tap();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.botDialogSubmitted)).toEqual({
        name: "Pocket",
        role: "Writer",
      });
    });
  });
}
