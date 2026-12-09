import { test, expect } from "@playwright/test";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { resolve, extname, join } from "node:path";
import { tmpdir } from "node:os";
import { signedIn } from "./signed-in.ts";
import { managedHost } from "./support/managed-host";
import { openFolder } from "./support/projects.ts";

test.beforeEach(async ({ page, baseURL }) => {
  if (baseURL !== "http://localhost:15396") return;
  await page.route("http://localhost:15396/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/api/")) return route.fallback();
    const file = path.startsWith("/assets/") ? path.slice(1) : "index.html";
    const types: Record<string, string> = {
      ".js": "text/javascript",
      ".css": "text/css",
      ".html": "text/html",
      ".woff2": "font/woff2",
    };
    await route.fulfill({
      body: await readFile(resolve("apps/desktop/dist", file)),
      contentType: types[extname(file)] ?? "application/octet-stream",
    });
  });
});

test("terminal copies with Super, Ctrl+Shift and Insert shortcuts, pastes once, and preserves Ctrl+C", async ({
  page,
  context,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "clipboard-project-"));
  // The workspace suite also runs this spec, without the clipboard config's permissions.
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  try {
    await signedIn(page);
    await managedHost(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Switch machine" }).click();
    await page.getByRole("menuitem", { name: /Second machine/ }).click();
    await openFolder(page, directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "Terminal", exact: true }).click();
    const terminal = page.getByLabel("Terminal output").filter({ visible: true });
    await expect(terminal).toHaveAttribute("aria-busy", "false");
    const output = terminal.locator(".xterm-rows");
    await expect(output).toContainText("$");
    await terminal.click();
    await expect(terminal.locator(".xterm-helper-textarea")).toBeFocused();

    await page.keyboard.type("printf 'COPY_ME\\n'");
    await page.keyboard.press("Enter");
    const copied = output.getByText("COPY_ME", { exact: true });
    await expect(copied).toBeVisible();
    await copied.dblclick({ force: true });
    await page.keyboard.press("Meta+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("COPY_ME");
    await page.evaluate(() => navigator.clipboard.writeText("old clipboard"));
    await page.keyboard.press("Control+Shift+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("COPY_ME");

    await page.evaluate(() => navigator.clipboard.writeText("old clipboard"));
    await page.keyboard.press("Control+Insert");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("COPY_ME");

    await terminal.click();
    await page.evaluate(() => navigator.clipboard.writeText("printf 'PASTE_%s\\n' OK"));
    await page.keyboard.press("Meta+v");
    await expect(output).toContainText("printf 'PASTE_%s");
    await page.keyboard.press("Enter");
    await expect(output.getByText("PASTE_OK", { exact: true })).toBeVisible();

    await page.evaluate(() => navigator.clipboard.writeText("printf 'SHIFT_%s\\n' OK"));
    await page.keyboard.press("Control+Shift+v");
    await expect(output).toContainText("printf 'SHIFT_%s");
    await page.keyboard.press("Enter");
    await expect(output.getByText("SHIFT_OK", { exact: true })).toBeVisible();
    await expect(output.getByText("SHIFT_OK", { exact: true })).toHaveCount(1);

    await page.evaluate(() => navigator.clipboard.writeText("printf 'INSERT_%s\\n' OK"));
    await page.keyboard.press("Shift+Insert");
    await expect(output).toContainText("printf 'INSERT_%s");
    await page.keyboard.press("Enter");
    await expect(output.getByText("INSERT_OK", { exact: true })).toBeVisible();
    await expect(output.getByText("INSERT_OK", { exact: true })).toHaveCount(1);

    // A program copies through the terminal with OSC 52, as Claude Code sends an MCP server's
    // sign-in URL: the clipboard gets the whole URL, though it is wider than the terminal.
    const url =
      "https://mcp.example.com/oauth/authorize?response_type=code&client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fclaude-code-client-metadata&code_challenge=dqEuAldPxMab01ZvSYFkAgCtT3amuvnqY8&redirect_uri=http%3A%2F%2Flocalhost%3A56158%2Fcallback&state=SszLvU&scope=account%3Aread+brands%3Aread";
    await page.evaluate(() => navigator.clipboard.writeText("old clipboard"));
    await page.keyboard.type(
      `printf '\\033]52;c;%s\\007' ${Buffer.from(url).toString("base64")}; printf 'OSC_%s\\n' SENT`,
    );
    await page.keyboard.press("Enter");
    await expect(output.getByText("OSC_SENT", { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url);
    // Asking for the clipboard back is ignored: it neither answers nor changes what was copied.
    await page.keyboard.type("printf '\\033]52;c;?\\007'; printf 'QUERY_%s\\n' DONE");
    await page.keyboard.press("Enter");
    await expect(output.getByText("QUERY_DONE", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);

    await page.keyboard.type("sleep 1; printf 'STILL_%s\\n' RUNNING");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Meta+c");
    await expect(output.getByText("STILL_RUNNING", { exact: true })).toBeVisible();
    await page.keyboard.type("sleep 30");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Control+c");
    await page.keyboard.type("printf 'INTERRUPT_%s\\n' OK");
    await page.keyboard.press("Enter");
    await expect(output.getByText("INTERRUPT_OK", { exact: true })).toBeVisible({ timeout: 3000 });

    await context.clearPermissions();
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          readText: async () => {
            throw new Error("Denied");
          },
        },
      }),
    );
    await page.keyboard.press("Meta+v");
    await expect(page.getByRole("alert")).toContainText("Could not paste from the clipboard");
    await page.keyboard.type("exit");
    await page.keyboard.press("Enter");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("terminal links open on click, and copy whole from their menu though drawn on two lines", async ({
  page,
  context,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "links-project-"));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const url = "https://auth.example.test/oauth/authorize?client_id=5693fc50&state=88093c76";
  await context.route("https://auth.example.test/**", (route) =>
    route.fulfill({ body: "signed in", contentType: "text/plain" }),
  );
  try {
    await signedIn(page);
    await managedHost(page);
    await page.goto("/");
    await page.getByRole("button", { name: "Switch machine" }).click();
    await page.getByRole("menuitem", { name: /Second machine/ }).click();
    await openFolder(page, directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "Terminal", exact: true }).click();
    const terminal = page.getByLabel("Terminal output").filter({ visible: true });
    await expect(terminal).toHaveAttribute("aria-busy", "false");
    const output = terminal.locator(".xterm-rows");
    await expect(output).toContainText("$");
    await terminal.click();

    // As agy prints a sign-in address: a hyperlink (OSC 8) it draws as two lines of text.
    const [head, tail] = [url.slice(0, 40), url.slice(40)];
    const link = (text: string) => `\\033]8;;${url}\\033\\\\${text}\\033]8;;\\033\\\\`;
    await page.keyboard.type(`clear; printf '${link(head)}\\n${link(tail)}\\nLINKS_DONE\\n'`);
    await page.keyboard.press("Enter");
    await expect(output.getByText("LINKS_DONE", { exact: true })).toBeVisible();
    const second = output.getByText(tail.slice(0, 12)).last();

    // xterm's screen layer lies over its rows, and takes the pointer for them.
    await second.hover({ force: true });
    await second.click({ button: "right", force: true });
    await page.getByRole("menuitem", { name: "Copy link" }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url);

    // xterm looks for a link again only once the pointer reaches another cell, as it will.
    const opened = context.waitForEvent("page");
    await second.click({ force: true, position: { x: 4, y: 8 } });
    expect((await opened).url()).toBe(url);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
