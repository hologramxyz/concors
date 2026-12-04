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
  const fromDesktop = createRequire(`${desktop}package.json`);
  const vitePath = fromDesktop.resolve("vite");
  const vite = (await import(pathToFileURL(vitePath).href)) as {
    createServer(config: object): Promise<ViteServer & { listen(): Promise<ViteServer> }>;
  };
  const created = await vite.createServer({
    configFile: `${desktop}vite.config.ts`,
    root: desktop,
    logLevel: "error",
    server: { port: 0, strictPort: false, host: "127.0.0.1", hmr: false },
    // The harness sits outside the desktop app, where its packages are not installed.
    resolve: {
      alias: {
        "@concors/supervisor-character/styles.css": fromDesktop.resolve(
          "@concors/supervisor-character/styles.css",
        ),
      },
    },
  });
  server = await created.listen();
  origin = (server.resolvedUrls?.local[0] ?? "").replace(/\/$/, "");
});

test.afterAll(async () => {
  await server?.close();
});

async function openHarness(page: Page) {
  // The harness page has no error UI of its own; its errors explain an empty page.
  page.on("pageerror", (error) => console.error(`harness: ${error.message}`));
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
  // An iPhone 13 screen: the app's webview fills it, with the safe areas set by the harness.
  viewport: { width: 390, height: 844 },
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
      // Create fills the footer's width, and without a name it makes nothing and asks for one.
      const footerArea = dialog.locator('[data-slot="dialog-footer"]');
      await expect(footerArea.getByRole("button", { name: "Create", exact: true })).toHaveCount(1);
      const [createBox, footerInner] = [
        await create.boundingBox(),
        await footerArea.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return (
            box.width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
          );
        }),
      ];
      expect(Math.abs((createBox?.width ?? 0) - footerInner)).toBeLessThanOrEqual(1);
      await expect(create).toBeEnabled();
      await create.tap();
      await expect(dialog).toBeVisible();
      await expect(nameField).toBeFocused();
      await expect.poll(() => page.evaluate(() => window.botDialogSubmitted)).toBeUndefined();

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
      // The colour swatches are circles, as on a desktop, each in a 44pt target.
      const swatches = await dialog
        .getByRole("radiogroup", { name: "Color", exact: true })
        .locator("[data-swatch]")
        .evaluateAll((all) =>
          all.map((swatch) => {
            const box = swatch.getBoundingClientRect();
            const target = swatch.closest("label")?.getBoundingClientRect();
            return {
              round: getComputedStyle(swatch).borderRadius === "50%" && box.width === box.height,
              target: Math.min(target?.width ?? 0, target?.height ?? 0),
            };
          }),
        );
      expect(swatches).toHaveLength(12);
      for (const swatch of swatches) {
        expect(swatch.round).toBe(true);
        expect(swatch.target).toBeGreaterThanOrEqual(44);
      }
      // Nothing is wider than the sheet, and the footer clears the home indicator.
      expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      const footer = dialog.locator('[data-slot="dialog-footer"]');
      expect(
        await footer.evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingBottom)),
      ).toBeGreaterThanOrEqual(34);
      // The board, no taller than 140pt with its character at 72, and the name stay on top; the
      // role picks and the four groups scroll under them, down to the footer's divider.
      const board = dialog.locator("[data-bot-board]");
      const boardBox = await board.boundingBox();
      expect(boardBox && boardBox.height).toBeLessThanOrEqual(140);
      const character = board.locator(".supervisor-character");
      expect((await character.boundingBox())?.width).toBe(72);
      await expect(board.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
      const scroll = dialog.locator("[data-bot-dialog-scroll]");
      expect(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await expect(scroll.getByRole("group", { name: "Role choices" })).toBeAttached();
      await expect(dialog.getByRole("textbox", { name: "Role" })).toHaveCount(0);
      const [scrollBox, footerBox] = [await scroll.boundingBox(), await footer.boundingBox()];
      expect(
        scrollBox && footerBox && Math.abs(scrollBox.y + scrollBox.height - footerBox.y),
      ).toBeLessThanOrEqual(1);
      // Every character has drawn its look before the picture.
      const allDrawn = () =>
        expect
          .poll(
            () =>
              dialog
                .locator(".supervisor-character")
                .evaluateAll((all) =>
                  all.every((el) => el.getAttribute("data-material-status") === "ready"),
                ),
            { timeout: 20000 },
          )
          .toBe(true);
      await allDrawn();
      await page.screenshot({ path: test.info().outputPath(`phone-sheet-top-${scheme}.png`) });

      const before = await board.boundingBox();
      await dialog
        .getByRole("radiogroup", { name: "Color", exact: true })
        .locator("label")
        .nth(4)
        .tap();
      await expect(character).toHaveAttribute("data-palette", "blue");
      await scroll.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      await dialog
        .getByRole("radiogroup", { name: "Face", exact: true })
        .locator("label")
        .last()
        .tap();
      await expect(character).toHaveAttribute("data-face", "face-pleading");
      await dialog
        .getByRole("radiogroup", { name: "Material", exact: true })
        .locator("label")
        .last()
        .tap();
      await expect(character).toHaveAttribute("data-material", "fur");
      // The board and name stay put while the rest scrolls.
      expect(await board.boundingBox()).toEqual(before);
      await expect(nameField).toBeInViewport();
      // Colours, materials and faces in view together, under the board.
      await scroll.evaluate((el) => {
        // The groups in order: Body, Color, Material, Face.
        const color = el.querySelectorAll('[role="radiogroup"]')[1];
        if (color instanceof HTMLElement)
          el.scrollTop += color.getBoundingClientRect().top - el.getBoundingClientRect().top - 4;
      });
      for (const group of ["Color", "Material", "Face"])
        await expect(dialog.getByRole("radiogroup", { name: group, exact: true })).toBeInViewport();
      // Every character on screen has drawn its look before the picture.
      await expect
        .poll(
          () =>
            dialog
              .locator(".supervisor-character")
              .evaluateAll((all) =>
                all.every((el) => el.getAttribute("data-material-status") === "ready"),
              ),
          { timeout: 20000 },
        )
        .toBe(true);
      await page.screenshot({ path: test.info().outputPath(`phone-sheet-scrolled-${scheme}.png`) });

      // A focused control in the scrolling part is brought into view.
      await scroll.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      const firstBody = dialog.getByRole("radiogroup", { name: "Body" }).getByRole("radio").first();
      await firstBody.focus();
      await expect(firstBody.locator("..")).toBeInViewport();
      // A pick names the unnamed bot and sets its role; a name typed after it is kept.
      await dialog.getByRole("group", { name: "Role choices" }).getByText("Writer").tap();
      await expect(nameField).toHaveValue("Writer");
      await nameField.fill("Pocket");
      await create.tap();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.botDialogSubmitted)).toEqual({
        name: "Pocket",
        role: "Writer",
      });
    });
  });
}
