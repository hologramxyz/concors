import { managedHost } from "./support/managed-host.ts";
import { seedProject } from "./support/projects.ts";
import { test, expect, signedIn } from "./signed-in.ts";

test("projects on both machines stay visible when opening and searching across hosts", async ({
  page,
}) => {
  await signedIn(page);
  await managedHost(page);
  await page.goto("/");
  await seedProject(page, "Local test studio", process.cwd());
  await seedProject(page, "Remote test studio", process.cwd(), { url: "ws://127.0.0.1:7430/ws" });
  const local = page.getByRole("region", { name: "This computer", exact: true });
  const cloud = page.getByRole("region", { name: "Second machine", exact: true });
  await expect(page.getByRole("button", { name: "Workspace: Personal" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Switch machine" })).toHaveCount(0);
  await expect(local).toContainText("Local test studio");
  await expect(cloud).toContainText("Remote test studio");
  await cloud.getByText("Remote test studio", { exact: true }).first().click();
  await expect(local).toContainText("Local test studio");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Search" });
  await expect(search).toContainText("This computer");
  await expect(search).toContainText("Second machine");
  await search.getByText("Local test studio", { exact: false }).first().click();
  await expect(search).toHaveCount(0);
  await page.reload();
  await expect(local).toContainText("Local test studio");
  await expect(cloud).toContainText("Remote test studio");
});
