import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { chooseProvider } from "./support/agents.ts";

test("MCP servers are set once for the machine, keep their secrets there, and show in each chat", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-mcp-"));
  page.on("dialog", (dialog) => void dialog.accept());
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "MCP", directory);
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Settings" })
      .getByRole("button", { name: "Connected tools (MCP)", exact: true })
      .click();
    const section = page.getByRole("region", { name: "Connected tools (MCP)" });
    await expect(section).toContainText("No MCP servers yet");

    await page.getByRole("button", { name: "Add server" }).click();
    const editor = page.getByRole("dialog", { name: "Add an MCP server" });
    await editor.getByLabel("Name").fill("github");
    await editor.getByLabel("Command").fill("npx");
    await editor.getByLabel("Arguments").fill("-y\n@modelcontextprotocol/server-github");
    await editor.getByRole("button", { name: "Add a variable" }).click();
    await editor.getByLabel("Environment variables name 1").fill("GITHUB_TOKEN");
    await editor.getByLabel("Environment variables value 1").fill("ghp_secret_value");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toHaveCount(0);
    await expect(section).toContainText("npx -y @modelcontextprotocol/server-github");
    await expect(section).toContainText("Secrets saved on the machine: GITHUB_TOKEN");
    await expect(page.getByText("ghp_secret_value")).toHaveCount(0);

    // Editing shows the saved secret by name only, and keeps it when left blank.
    await section.getByRole("button", { name: "Edit github" }).click();
    const edit = page.getByRole("dialog", { name: "Edit github" });
    await expect(edit.getByLabel("Environment variables value 1")).toHaveAttribute(
      "placeholder",
      "Saved; leave blank to keep",
    );
    await expect(edit.getByLabel("Environment variables value 1")).toHaveValue("");
    await edit.getByLabel("Arguments").fill("stdio");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(section).toContainText("npx stdio");
    await expect(section).toContainText("Secrets saved on the machine: GITHUB_TOKEN");

    // Each chat shows the servers its agent loaded, from the pane's menu.
    await page.getByRole("button", { name: "Back to app", exact: true }).click();
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    await expect(page.getByRole("textbox", { name: "Message Codex" })).toBeEnabled();
    await page.getByRole("button", { name: "Pane actions" }).last().click();
    await page.getByRole("menuitem", { name: "MCP servers" }).click();
    const status = page.getByRole("list", { name: "MCP server status" });
    await expect(status.getByRole("listitem")).toHaveText([
      /Concors schedules \(built in\)\s*Connected/,
      /github\s*Needs sign-in/,
    ]);
    // A server that needs sign-in opens its page in the browser. This one returns to the machine,
    // so the address the browser ends on can be pasted back to finish.
    const signInPage = page.context().waitForEvent("page");
    await status.getByRole("button", { name: "Sign in to github" }).click();
    expect((await signInPage).url()).toBe("https://example.com/oauth/github");
    const progress = page.getByRole("group", { name: "Signing in to github" });
    const address = progress.getByLabel("Address your browser ended on for github");
    await address.fill("http://localhost:4567/callback?code=wrong");
    await progress.getByRole("button", { name: "Finish" }).click();
    await expect(progress.getByRole("alert")).toContainText("Invalid sign-in code");
    await address.fill("http://localhost:4567/callback?code=fixture-code&state=s");
    await progress.getByRole("button", { name: "Finish" }).click();
    await expect(status.getByRole("listitem")).toHaveText([
      /Concors schedules \(built in\)\s*Connected/,
      /github\s*Connected/,
    ]);
    await expect(progress).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(status).toHaveCount(0);

    // Typed in the chat, /mcp opens the same list rather than reaching the agent, whose own
    // /mcp menu cannot be used from a chat.
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("/mcp");
    await composer.press("Enter");
    await expect(status.getByRole("listitem")).toHaveText([
      /Concors schedules \(built in\)\s*Connected/,
      /github\s*Connected/,
    ]);
    // Reloading restarts the chat's agent so it reads its servers anew; the list stays.
    await page
      .getByRole("dialog", { name: "MCP servers" })
      .getByRole("button", { name: "Reload servers", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "MCP servers" }).getByRole("button", { name: "Reloading…" }),
    ).toHaveCount(0);
    await expect(status.getByRole("listitem")).toHaveText([
      /Concors schedules \(built in\)\s*Connected/,
      /github\s*(Connected|Needs sign-in)/,
    ]);
    await expect(page.getByRole("dialog", { name: "MCP servers" }).getByRole("alert")).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    await expect(status).toHaveCount(0);
    await expect(composer).toHaveValue("");
    await expect(page.getByRole("log").getByText("/mcp", { exact: true })).toHaveCount(0);
    await expect(composer).toBeEnabled();

    // Removing clears it from the machine.
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Settings" })
      .getByRole("button", { name: "Connected tools (MCP)", exact: true })
      .click();
    await section.getByRole("button", { name: "Remove github" }).click();
    await expect(section).toContainText("No MCP servers yet");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("popular MCP servers are added from Discover with one click", async ({ page }) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-mcp-discover-"));
  page.on("dialog", (dialog) => void dialog.accept());
  try {
    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "MCP discover", directory);
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Settings" })
      .getByRole("button", { name: "Connected tools (MCP)", exact: true })
      .click();
    const section = page.getByRole("region", { name: "Connected tools (MCP)" });
    const discover = page.getByRole("list", { name: "MCP servers to add" });
    await expect(discover.getByRole("listitem")).toHaveCount(18);
    const logos = discover.locator("img");
    await expect(logos).toHaveCount(18);
    await expect
      .poll(() =>
        logos.evaluateAll((images) =>
          images.every((image) => image instanceof HTMLImageElement && image.naturalWidth > 0),
        ),
      )
      .toBe(true);
    await page.screenshot({ path: test.info().outputPath("mcp-discover.png"), fullPage: true });
    await discover.getByRole("button", { name: "Add Linear", exact: true }).click();
    // On the machine, at Linear's own address, and marked added in Discover.
    await expect(section).toContainText("https://mcp.linear.app/mcp");
    await expect(section.locator("img")).toHaveCount(19);
    await expect(discover.getByRole("listitem").filter({ hasText: "Linear" })).toContainText(
      "Added",
    );
    await expect(discover.getByRole("button", { name: "Add Linear" })).toHaveCount(0);
    // Removed, it can be added again.
    await section.getByRole("button", { name: "Remove linear" }).click();
    await expect(discover.getByRole("button", { name: "Add Linear", exact: true })).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
