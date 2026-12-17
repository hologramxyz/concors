import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  "base64",
);

test("a web page opens in the browser with the styles, scripts and images beside it", async ({
  page,
}) => {
  const root = mkdtempSync(join(tmpdir(), "concors-html-page-"));
  mkdirSync(join(root, "site", "img"), { recursive: true });
  writeFileSync(
    join(root, "site", "index.html"),
    `<!doctype html><html><head><title>Draft</title>
<link rel="stylesheet" href="style.css">
<script src="app.js"></script></head>
<body><h1>Launch page</h1><p id="status">Script did not run</p>
<img alt="Dot" src="img/dot.png"><div id="banner"></div></body></html>`,
  );
  writeFileSync(
    join(root, "site", "style.css"),
    "h1 { color: rgb(255, 0, 0); } #banner { width: 10px; height: 10px; background: url(img/dot.png); }",
  );
  writeFileSync(
    join(root, "site", "app.js"),
    "addEventListener('DOMContentLoaded', () => { document.getElementById('status').textContent = 'Script ran'; });",
  );
  writeFileSync(join(root, "site", "img", "dot.png"), PNG);
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Web page", root);
    await page.getByRole("button", { name: "Toggle project files" }).click();
    const tree = page.getByRole("complementary", { name: "Project files" });
    await tree.getByRole("treeitem", { name: "site", exact: true }).click();
    await tree.getByRole("treeitem", { name: "index.html", exact: true }).click();
    const tab = page.getByRole("region", { name: "File site/index.html" });
    const open = tab.getByRole("button", { name: "Open in browser" });
    await expect(open).toBeEnabled();
    const [opened] = await Promise.all([page.waitForEvent("popup"), open.click()]);
    await expect(opened.getByRole("heading", { name: "Launch page" })).toHaveCSS(
      "color",
      "rgb(255, 0, 0)",
    );
    await expect(opened.getByText("Script ran")).toBeVisible();
    await expect
      .poll(() =>
        opened
          .getByRole("img", { name: "Dot" })
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBe(1);
    await expect(opened.locator("#banner")).toHaveCSS(
      "background-image",
      /^url\("data:image\/png;base64,/,
    );
    await expect(tab.getByRole("button", { name: "Open in browser" })).toBeEnabled();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("files up to 4 MB open in the editor, and a larger page still opens in the browser", async ({
  page,
}) => {
  const root = mkdtempSync(join(tmpdir(), "concors-large-files-"));
  const filler = (bytes: number) => `<!-- ${"x".repeat(bytes)} -->`;
  writeFileSync(
    join(root, "Studio.html"),
    `<!doctype html><html><body><h1>Studio</h1>${filler(2_000_000)}</body></html>`,
  );
  writeFileSync(
    join(root, "Huge.html"),
    `<!doctype html><html><body><h1>Huge page</h1>${filler(5_000_000)}</body></html>`,
  );
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Large files", root);
    await page.getByRole("button", { name: "Toggle project files" }).click();
    const tree = page.getByRole("complementary", { name: "Project files" });
    await tree.getByRole("treeitem", { name: "Studio.html", exact: true }).click();
    const studio = page.getByRole("region", { name: "File Studio.html" });
    await expect(studio.getByText("Saved on machine.")).toBeVisible({ timeout: 15_000 });
    await expect(studio.getByRole("alert")).toHaveCount(0);

    await tree.getByRole("treeitem", { name: "Huge.html", exact: true }).click();
    const huge = page.getByRole("region", { name: "File Huge.html" });
    await expect(huge.getByRole("alert")).toHaveText(
      "This file is larger than 4 MB, the most the editor opens.",
    );
    await expect(huge.getByText("You can still see the page in your browser.")).toBeVisible();
    const open = huge.getByRole("status").getByRole("button", { name: "Open in browser" });
    const [opened] = await Promise.all([page.waitForEvent("popup"), open.click()]);
    await expect(opened.getByRole("heading", { name: "Huge page" })).toBeVisible({
      timeout: 20_000,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
