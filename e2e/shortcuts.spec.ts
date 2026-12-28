import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { BINDINGS } from "../apps/desktop/src/shortcuts/bindings.ts";
import { defaultKeymap, mainBinding, strokeLabel } from "../apps/desktop/src/shortcuts/keymap.ts";
import { tab, tabs } from "./support/tabs.ts";
import { reportNonMac } from "./support/platform.ts";

test.beforeEach(({ context }) => reportNonMac(context));

test("workspace shortcuts create, search, split and close the active pane without leaking into terminals", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-shortcuts-"));
  try {
    await signedIn(page);
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Open project menu", exact: true }).first(),
    ).toBeEnabled();
    await expect(page.getByRole("button", { name: "Keyboard shortcuts", exact: true })).toHaveCount(
      0,
    );
    await page.getByRole("button", { name: /^Account:/ }).click();
    await expect(page.getByRole("menuitem")).toHaveText([
      /^Settings/,
      "Set up Concors",
      "Get the iOS app",
      "Sign out",
    ]);
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Settings" })
      .getByRole("button", { name: "Keyboard shortcuts", exact: true })
      .click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(
      page.getByRole("heading", { level: 1, name: "Keyboard shortcuts", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Back to app", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+n");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // A new workspace opens on the start screen; its Terminal chip starts a shell there.
    await page
      .getByRole("group", { name: "Start with", exact: true })
      .filter({ visible: true })
      .getByRole("button", { name: "Terminal", exact: true })
      .click();
    await expect(page.locator(".concors-terminal .xterm").filter({ visible: true })).toHaveCount(1);
    await page.getByRole("button", { name: "Open project menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Clone repository", exact: true }).click();
    await page.getByRole("button", { name: "Paste a URL", exact: true }).click();
    await page.getByLabel("Repository URL or local path").focus();
    // Workspace actions must not escape a form dialog.
    await page.keyboard.press("Control+Shift+t");
    await expect(page.getByRole("menu")).toHaveCount(0);
    expect(
      await page.evaluate(() => {
        const event = new KeyboardEvent("keydown", {
          key: "w",
          code: "KeyW",
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        });
        document.activeElement?.dispatchEvent(event);
        return event.defaultPrevented;
      }),
    ).toBe(false);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Let the closing dialog restore focus before moving it into the terminal.
    await expect(
      page.getByRole("button", { name: "Open project menu", exact: true }),
    ).toBeFocused();
    await page.locator(".concors-terminal textarea").filter({ visible: true }).focus();
    await page.keyboard.type(`cd '${directory}'`);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: basename(directory), exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Control+Shift+t");
    await page.keyboard.press("Enter");
    // The shortcut opens a tab on the start screen, whose chips start the other profiles.
    await page
      .getByRole("group", { name: "Start with", exact: true })
      .filter({ visible: true })
      .getByRole("button", { name: "Codex", exact: true })
      .click();
    const tab = tabs(page).nth(1).locator("> button").first();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
    const panes = page.getByRole("region", { name: "Codex pane", exact: true });
    await expect(panes).toHaveCount(1);
    await expect(page.getByLabel("Terminal output").filter({ visible: true })).toContainText(
      "CODEX_TERMINAL_READY",
    );
    await panes.first().locator("textarea").focus();
    // Ctrl+K stays in the terminal; the app variant opens search.
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("Control+Shift+k");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByPlaceholder("Search projects, tabs, and commands…").fill("Shortcuts");
    await page.getByRole("option", { name: /Shortcuts/ }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Keyboard shortcuts", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toContainText("Ctrl+Shift+P then Backspace");
    await page.getByRole("button", { name: "Back to app", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await panes.first().locator("textarea").focus();
    await page.keyboard.press("Control+Shift+p");
    await expect(page.locator("[data-shortcut-dialog]")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(panes).toHaveCount(2);
    await expect(page.getByRole("separator", { name: /Resize/ })).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
    const newPane = panes.last();
    await expect(newPane.locator("textarea")).toBeFocused();
    await page.keyboard.press("Control+Shift+p");
    const paneShortcuts = page.locator("[data-shortcut-dialog]");
    await expect(paneShortcuts).toBeVisible();
    // Emulate another terminal taking focus as the shortcut dialog releases its trap.
    await paneShortcuts.evaluate((dialog) => {
      const otherPane = document.querySelector<HTMLTextAreaElement>(
        '[data-pane-id][aria-label="Codex pane"] textarea',
      );
      const observer = new MutationObserver(() => {
        if (dialog.getAttribute("data-state") !== "closed") return;
        observer.disconnect();
        otherPane?.focus();
        if (otherPane && document.activeElement === otherPane)
          document.body.dataset.testFocusMoved = "";
      });
      observer.observe(dialog, { attributes: true, attributeFilter: ["data-state"] });
    });
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("body")).toHaveAttribute("data-test-focus-moved", "");
    await expect(panes).toHaveCount(3);
    await expect(page.getByRole("separator", { name: /Resize/ })).toHaveCount(2);
    await expect(page.locator('[role="separator"][aria-orientation="horizontal"]')).toHaveCount(1);
    await expect(panes.last().locator("textarea")).toBeFocused();
    await expect(
      panes.last().getByLabel("Terminal output").filter({ visible: true }),
    ).toContainText("CODEX_TERMINAL_READY");
    const closedId = await page.evaluate(() =>
      document.activeElement?.closest("[data-pane-id]")?.getAttribute("data-pane-id"),
    );
    // Closing a pane deliberately leaves its PTY alive; end this fixture first.
    await page.keyboard.type("exit");
    await page.keyboard.press("Enter");
    await expect(panes.last().getByRole("button", { name: "Start new session" })).toBeVisible();
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("Backspace");
    await expect(panes).toHaveCount(2);
    await expect(page.locator(`[data-pane-id="${closedId}"]`)).toHaveCount(0);
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("Enter");
    await expect(panes).toHaveCount(3);
    // Repeated keydown events must not create additional panes.
    await page.evaluate(() =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "p",
          code: "KeyP",
          ctrlKey: true,
          shiftKey: true,
          repeat: true,
          bubbles: true,
        }),
      ),
    );
    await expect(panes).toHaveCount(3);
    await expect(
      page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: /Open in terminal.*Codex/ }),
    ).toHaveCount(1); // Three panes, one split tab: the sidebar lists the tab once.
    await expect(
      panes.getByLabel("Terminal output").filter({ hasText: "CODEX_TERMINAL_READY" }),
    ).toHaveCount(3);
    // The daemon is shared by acceptance tests; stop our fixture before detaching its pane.
    for (const pane of await panes.all()) {
      const input = pane.locator("textarea");
      await input.focus();
      await page.keyboard.type("exit");
      await input.press("Enter");
      await expect(pane.getByRole("button", { name: "Start new session" })).toBeVisible();
    }
    await expect(
      page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: /Open in terminal.*Codex/ }),
    ).toHaveCount(0);
    await panes.first().focus();
    await page.keyboard.press("Control+Shift+t");
    await page.keyboard.press("Backspace");
    await expect(panes).toHaveCount(0);
    await expect(tab).toHaveCount(0);
    await page.keyboard.press("Control+Shift+k");
    await page.getByPlaceholder("Search projects, tabs, and commands…").fill(basename(directory));
    await page
      .locator('[data-search-result="workspace"]')
      .filter({ hasText: basename(directory) })
      .click();
    await expect(
      page.getByRole("heading", { name: basename(directory), exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Control+Shift+k");
    await page.getByPlaceholder("Search projects, tabs, and commands…").fill("New tab");
    await page.getByRole("option", { name: /New tab/ }).click();
    await expect(
      page.getByRole("group", { name: "Start with", exact: true }).filter({ visible: true }),
    ).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("shortcuts have a dedicated settings page and stay out of the account menu", async ({
  page,
}) => {
  await signedIn(page);
  await page.goto("/");
  const account = page.getByRole("button", { name: /^Account:/ });
  await account.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    /^Settings/,
    "Set up Concors",
    "Get the iOS app",
    "Sign out",
  ]);
  await expect(menu.getByText("E2E User", { exact: true })).toBeVisible();
  await expect(menu.getByText("e2e@example.com", { exact: true })).toBeVisible();
  await expect(menu.getByText("Personal organization", { exact: true })).toHaveCount(0);
  await expect(menu.locator('[data-slot="dropdown-menu-label"]')).toHaveText(
    "E2E Usere2e@example.com",
  );
  await page.screenshot({ path: "test-results/account-menu-clean.png" });
  await expect(page.getByRole("menuitem", { name: "Settings", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  const settings = page.getByRole("navigation", { name: "Settings" });
  const shortcuts = settings
    .getByRole("region", { name: "Preferences" })
    .getByRole("button", { name: "Keyboard shortcuts", exact: true });
  await shortcuts.focus();
  await page.keyboard.press("Enter");
  await expect(shortcuts).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 2 })).toHaveText([
    "Keyboard shortcuts",
    "Follow-ups",
    "Project",
    "Agent chat",
    "Tabs",
    "Panes",
  ]);
  await expect(main.locator("dt")).toHaveCount(BINDINGS.length);
  for (const binding of BINDINGS) {
    const label = main.getByText(binding.label, { exact: true });
    await expect(label).toHaveCount(1);
    await expect(label.locator("..").locator("kbd")).toHaveText(
      mainBinding(defaultKeymap(false)[binding.id], false)?.keys.map((stroke) =>
        strokeLabel(stroke),
      ) ?? [],
    );
  }
  await page.screenshot({ path: "test-results/settings-shortcuts-light.png" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.setViewportSize({ width: 600, height: 850 });
  await expect.poll(() => main.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: "test-results/settings-shortcuts-narrow-dark.png" });

  await settings.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.keyboard.press("Control+Shift+Slash");
  await expect(shortcuts).toHaveAttribute("aria-current", "page");
  await settings.getByRole("button", { name: "Back to app", exact: true }).click();
  await expect(account).toBeVisible();
  await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
  await page.keyboard.press("Control+Shift+Slash");
  await expect(shortcuts).toHaveAttribute("aria-current", "page");
  await settings.getByRole("button", { name: "Back to app", exact: true }).click();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
});

test("Mac workspace shortcuts use physical Control and display matching hints", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-mac-shortcuts-"));
  try {
    // Exercise the Mac branch in browser CI; this does not simulate native macOS accelerators.
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }),
    );
    await signedIn(page);
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: "Open project menu", exact: true }).first(),
    ).toBeEnabled();
    await page.keyboard.press("Control+Shift+n");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("group", { name: "Start with" })
      .getByRole("button", { name: "Terminal", exact: true })
      .click();
    await page.locator(".concors-terminal textarea").filter({ visible: true }).focus();
    await page.keyboard.type(`cd '${directory}'`);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: basename(directory), exact: true }),
    ).toBeVisible();
    const panes = page.getByRole("region", { name: "Terminal pane", exact: true });
    await expect(panes).toHaveCount(1);
    // One chip per press, in the tour's symbols: ⌃⇧T then ↩.
    await page.getByRole("button", { name: "New tab", exact: true }).hover();
    const chips = page.getByRole("tooltip").locator("kbd");
    await expect(chips).toHaveCount(2);
    await expect(chips.first().getByRole("img", { name: "Control" })).toBeVisible();
    await expect(chips.first().getByRole("img", { name: "Shift" })).toBeVisible();
    await expect(chips.first()).toHaveText("T");
    await expect(chips.nth(1).getByRole("img", { name: "Return" })).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Pane actions", exact: true })).toBeEnabled();
    await panes.first().focus();
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("ArrowRight");
    await expect(panes).toHaveCount(2);
    await expect
      .poll(() => panes.last().evaluate((pane) => pane.contains(document.activeElement)))
      .toBe(true);
    await page.keyboard.press("Control+Shift+p");
    await page.keyboard.press("Backspace");
    await expect(panes).toHaveCount(1);
    expect(page.isClosed()).toBe(false);
    await page.keyboard.press("Control+Shift+t");
    await page.keyboard.press("Backspace");
    await expect(panes).toHaveCount(0);
    await page.keyboard.press("Control+Shift+Slash");
    await expect(page.getByRole("main")).toContainText("Escape cancels a sequence.");
    await expect(page.getByRole("main")).not.toContainText("Default Mac bindings");
    const closePane = page
      .getByRole("main")
      .getByText("Close pane", { exact: true })
      .locator("..")
      .locator("kbd");
    await expect(closePane).toHaveCount(2);
    await expect(closePane.first().getByRole("img", { name: "Control" })).toBeVisible();
    await expect(closePane.first()).toHaveText("P");
    await expect(closePane.nth(1).getByRole("img", { name: "Delete" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("menus, Search and the sequence panel draw shortcuts as key chips", async ({ page }) => {
  await signedIn(page);
  await page.goto("/");
  const workspaceMenu = page.getByRole("button", { name: "Open project menu", exact: true });
  await expect(workspaceMenu.first()).toBeEnabled();

  await workspaceMenu.first().click();
  await expect(
    page.getByRole("menuitem", { name: "New project", exact: true }).locator("kbd"),
  ).toHaveText("Ctrl+Shift+N");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /^Account:/ }).click();
  await expect(
    page.getByRole("menuitem", { name: "Settings", exact: true }).locator("kbd"),
  ).toHaveText("Ctrl+Shift+,");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+Shift+n");
  await page
    .getByRole("group", { name: "Start with", exact: true })
    .filter({ visible: true })
    .getByRole("button", { name: "Terminal", exact: true })
    .click();
  await expect(page.locator(".concors-terminal .xterm").filter({ visible: true })).toHaveCount(1);

  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: "New chat", exact: true }).locator("kbd"),
  ).toHaveText(["Ctrl+Shift+T", "Enter"]);
  await expect(
    page.getByRole("menuitem", { name: "Resume a chat", exact: true }).locator("kbd"),
  ).toHaveText(["Ctrl+Shift+T", "R"]);
  await expect(
    page.getByRole("menuitem", { name: "Terminal", exact: true }).locator("kbd"),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+Shift+t");
  const panel = page.getByRole("dialog", { name: "Tab", exact: true });
  await expect(panel.locator('[data-slot="dialog-description"] kbd')).toHaveText("Ctrl+Shift+T");
  await expect(panel.getByRole("button", { name: /^Resume a chat/ }).locator("kbd")).toHaveText(
    "R",
  );
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+Shift+k");
  await page.getByPlaceholder("Search projects, tabs, and commands…").fill("Resume a chat");
  await expect(page.getByRole("option", { name: /^Resume a chat/ }).locator("kbd")).toHaveText([
    "Ctrl+Shift+T",
    "R",
  ]);
  await page.keyboard.press("Escape");

  // A tab says nothing about shortcuts: a lone idle pane has no tooltip at all.
  await tab(page, 0).hover();
  await page.waitForTimeout(800);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(tab(page, 0)).not.toHaveAttribute("title");

  await page.keyboard.press("Control+Shift+k");
  await page.getByPlaceholder("Search projects, tabs, and commands…").fill("New pane to the right");
  await page.getByRole("option", { name: /^New pane to the right/ }).click();
  await expect(page.locator(".concors-terminal .xterm").filter({ visible: true })).toHaveCount(2);
});

test("each app teaches its own main shortcut, and Settings lists the rest beside it", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }),
  );
  await signedIn(page);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Open project menu", exact: true }).first(),
  ).toBeEnabled();
  const row = (label: string) =>
    page.getByRole("main").getByText(label, { exact: true }).locator("..");

  // A browser keeps ⌘T and ⌃Tab for itself, so its Settings never mention them.
  await page.keyboard.press("Control+Shift+Slash");
  await expect(row("New tab").locator("kbd")).toHaveCount(2);
  await expect(row("New tab")).not.toContainText("also");
  await expect(row("New tab").getByRole("img", { name: "Command" })).toHaveCount(0);
  await expect(row("Next tab")).not.toContainText("also");
  await expect(row("Search projects and tabs").locator("kbd")).toHaveCount(1);
  await expect(row("Search projects and tabs")).toContainText("also");
  await expect(row("Search projects and tabs")).toContainText("outside terminals");
  await expect(row("Rename tab")).toContainText("focused tab");
  await expect(page.getByRole("main")).not.toContainText("Desktop app only");
  await expect(page.getByRole("main")).not.toContainText("release the first combination");

  // Select only the native branch; this page keeps its browser runtime.
  await page.evaluate(() => Object.assign(window, { isTauri: true }));
  await page.getByRole("button", { name: "Back to app", exact: true }).click();
  await page.keyboard.press("Control+Shift+Slash");
  const newTab = row("New tab");
  await expect(newTab.locator("kbd")).toHaveCount(1);
  await expect(newTab.locator("kbd").getByRole("img", { name: "Command" })).toBeVisible();
  await expect(newTab.locator("kbd")).toHaveText("T");
  await expect(newTab).toContainText(/also\s*T\s*then/);
  await expect(row("Next tab").locator("kbd").getByRole("img", { name: "Control" })).toBeVisible();
  await expect(row("Next tab").locator("kbd")).toHaveCount(1);
  await expect(page.getByRole("main")).not.toContainText("Desktop app only");

  await page.getByRole("button", { name: "Back to app", exact: true }).click();
  await page.keyboard.press("Control+Shift+n");
  await page
    .getByRole("group", { name: "Start with", exact: true })
    .filter({ visible: true })
    .getByRole("button", { name: "Terminal", exact: true })
    .click();
  await page.getByRole("button", { name: "New tab options", exact: true }).click();
  const newChat = page.getByRole("menuitem", { name: "New chat", exact: true }).locator("kbd");
  await expect(newChat).toHaveCount(1);
  // A menu row's chips are hidden from its accessible name, so the role query has to look there.
  await expect(newChat.getByRole("img", { name: "Command", includeHidden: true })).toBeVisible();
  await expect(newChat).toHaveText("T");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+Shift+k");
  await page.getByRole("button", { name: "Commands", exact: true }).click();
  // No command row has an icon of its own, whichever kind of command it is. The only drawing left in
  // a row is its key chips and the selected-row check, which stays hidden until then.
  await expect(page.getByRole("option", { name: "Go to Machines", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Sign out", exact: true })).toBeVisible();
  await expect(page.getByRole("option").locator("svg:not(kbd svg):not(.opacity-0)")).toHaveCount(0);
  await expect(page.getByRole("option", { name: /^New tab/ }).locator("kbd")).toHaveCount(1);
});
