import { openFolder } from "./support/projects.ts";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";

test("GitHub clones show their folder's icon rather than a remote image, and project hover spans the action buttons", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-sidebar-"));
  // Sidebar icons come from the folder itself (a favicon or a repository initial, covered by
  // workspace-icons.spec.ts), so a GitHub clone must not load GitHub's preview image.
  const remoteImages: string[] = [];
  try {
    await signedIn(page);
    await page.route("https://opengraph.githubassets.com/**", (route) => {
      remoteImages.push(route.request().url());
      return route.fulfill({ status: 404, body: "" });
    });
    await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
      const server = socket.connectToServer();
      server.onMessage((raw) => {
        const event = JSON.parse(String(raw));
        if (event.type === "project.setups") {
          // The real clone lifecycle is tested separately; supply GitHub metadata without a network clone.
          for (const setup of event.setups)
            if (setup.name === "Sidebar images") {
              setup.mode = "clone";
              setup.repository = "git@github.com:hologramxyz/concors.git";
            }
        }
        socket.send(JSON.stringify(event));
      });
    });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    await expect(nav).toHaveCSS("width", "256px");
    for (const name of ["Sidebar images", "Local sidebar"]) {
      await mkdir(join(directory, name));
      await openFolder(page, join(directory, name));
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    }
    const row = nav.getByRole("button", { name: "Sidebar images", exact: true }).locator("..");
    for (const name of ["Sidebar images", "Local sidebar"]) {
      const button = nav.getByRole("button", { name, exact: true });
      await expect(button.locator('[data-project-icon="folder"] svg.lucide-folder')).toBeVisible();
      await expect(button.locator("img")).toHaveCount(0);
    }
    await page.mouse.move(0, 0);
    const project = nav.locator("[data-workspace-row]").first();
    const chats = nav.locator("[data-project-chat-list]").first();
    const tab = chats.locator("[data-tab-row]").first();
    await expect(tab).toBeVisible();
    const indent = async () => {
      const [chatBox, projectBox] = await Promise.all([tab.boundingBox(), project.boundingBox()]);
      return chatBox && projectBox && chatBox.x - projectBox.x;
    };
    await expect.poll(indent).toBe(0);
    const guide = () => chats.evaluate((el) => getComputedStyle(el, "::before").content);
    await expect.poll(guide).toBe("none");
    await project.hover();
    await expect.poll(guide).toBe('""');
    await tab.hover();
    await expect.poll(guide).toBe("none");
    await page.mouse.move(0, 0);
    await expect(row).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await row.getByRole("button", { name: "Actions for Sidebar images" }).hover();
    const actions = page.locator('[aria-label="Actions for Sidebar images"]');
    const [rowBox, triggerBox] = await Promise.all([row.boundingBox(), actions.boundingBox()]);
    if (!rowBox || !triggerBox) throw new Error("Expected the project row and its actions");
    expect(rowBox.x + rowBox.width - (triggerBox.x + triggerBox.width)).toBeGreaterThanOrEqual(4);
    const hovered = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(hovered).not.toBe("rgba(0, 0, 0, 0)");
    await row.getByRole("button", { name: "Sidebar images", exact: true }).hover();
    await expect(row).toHaveCSS("background-color", hovered);
    // An open menu keeps the row's fill and its "…", with the pointer elsewhere. The menu hides
    // the sidebar from the accessibility tree, so the row is found by its button's label.
    const openRow = actions.locator("xpath=ancestor::li[1]");
    await actions.click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.mouse.move(700, 600);
    await expect(openRow).toHaveCSS("background-color", hovered);
    await expect(actions).toHaveCSS("opacity", "1");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    const add = nav.getByRole("button", { name: "Open project menu", exact: true });
    const header = add.locator("../..");
    await add.hover();
    // Adding a project and folding the section are independent controls.
    await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(add).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const toggle = nav.getByRole("button", { name: "Projects", exact: true });
    await toggle.hover();
    await expect(header).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(add).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await toggle.click();
    await expect(project).toBeHidden();
    await toggle.click();
    await expect(project).toBeVisible();
    await page.reload();
    await expect(row.locator("svg.lucide-folder")).toBeVisible();
    await expect(row.locator("img")).toHaveCount(0);
    expect(remoteImages).toEqual([]);
    await page.setViewportSize({ width: 560, height: 850 });
    await expect(nav).toHaveCSS("width", "216px");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
