import { chooseProvider } from "./support/agents.ts";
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

test("the same project name on two machines keeps tasks and responses separate", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  await signedIn(page);
  await managedHost(page);
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const project = "Two copies";
  for (const options of [{}, { url: "ws://127.0.0.1:7430/ws" }]) {
    await seedProject(page, project, process.cwd(), options);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await button("Send message").click();
    await expect(page.locator("[data-pending-input]:visible")).toBeVisible();
  }
  await button("Tasks").click();
  const waiting = page.getByRole("region", { name: "Needs you", exact: true });
  const card = (host: string) =>
    waiting.locator("[data-session-card]").filter({ hasText: project }).filter({ hasText: host });
  await expect(card("This computer")).toContainText("Which color?");
  await expect(card("Second machine")).toContainText("Which color?");
  await page.screenshot({ path: info.outputPath("both-machines.png"), animations: "disabled" });
  await card("This computer").getByRole("button").filter({ hasText: project }).click();
  await page.getByRole("dialog").getByRole("radio", { name: "Blue Use blue" }).click();
  await button("Submit answer").click();
  await expect(page.getByRole("dialog")).toContainText("Which color?: Blue");
  await button("Close task").click();
  await expect(card("This computer")).toHaveCount(0);
  await expect(card("Second machine")).toContainText("Which color?");
});
