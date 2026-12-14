import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in";
import { seedProject } from "./support/projects";
import { chooseProvider } from "./support/agents";

test("answer a personal task and follow up in the same session without a team", async ({
  page,
}, info) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-personal-"));
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/team/")) requests.push(r.url());
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Personal studio", directory);
    await button("New tab options").click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await page.getByRole("textbox", { name: "Message Codex" }).fill("question");
    await button("Send message").click();
    await expect(page.getByRole("radio", { name: "Blue Use blue" })).toBeVisible();
    await button("Tasks").click();
    const waiting = page.getByRole("region", { name: "Needs you", exact: true });
    await expect(waiting).toContainText("Which color?");
    await page.screenshot({ path: info.outputPath("personal-board.png") });
    await button("List").click();
    await waiting.getByRole("button").filter({ hasText: "Personal studio" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: "Blue Use blue" })).toBeVisible();
    await page.screenshot({ path: info.outputPath("answer.png") });
    await dialog.getByRole("radio", { name: "Blue Use blue" }).click();
    await button("Submit answer").click();
    await expect(dialog).toContainText("Done");
    await dialog.getByRole("textbox", { name: "Message Codex" }).fill("hello again");
    await button("Send message").click();
    await expect(dialog.getByRole("log")).toContainText("Hello from Codex");
    await button("Close task").click();
    const done = page.getByRole("region", { name: "Done", exact: true });
    await expect(done).toContainText("Hello from Codex");
    await expect(waiting).toHaveCount(0);
    expect(requests).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
