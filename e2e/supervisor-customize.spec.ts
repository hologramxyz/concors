import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { overviewNav, supervisorNav } from "./support/overview.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

const url = "ws://127.0.0.1:7429/ws";

test("the Supervisor is customized from its row's menu and its avatar, and its name and character show everywhere", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "customize", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  try {
    await control.connect();
    await expect.poll(() => control.workspace).not.toBeNull();
    const sent = await control.requestAgent(
      { kind: "send", sessionId: cleanup.tests, text: "Please approve the test command" },
      crypto.randomUUID(),
    );
    expect(sent.outcome.status).toBe("ok");
    await expect
      .poll(() => control.agents.find((agent) => agent.id === cleanup.tests)?.status)
      .toBe("needs_input");
    await page.addInitScript(() => localStorage.setItem("concors.supervisor-open", "closed"));
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const row = page.locator("[data-supervisor-nav]");
    const dialog = page.getByRole("dialog", { name: "Customize Supervisor" });

    // From the row's menu: a name field, a character picker, Cancel and Save.
    await row.hover();
    await row.getByRole("button", { name: "Actions for Supervisor" }).click();
    await page.getByRole("menuitem", { name: "Customize" }).click();
    await expect(dialog).toBeVisible();
    const name = dialog.getByRole("textbox", { name: "Name" });
    await expect(name).toHaveValue("Supervisor");
    await expect(dialog.getByRole("radiogroup", { name: "Body" })).toBeVisible();
    await expect(dialog.getByRole("radiogroup", { name: "Colour" })).toBeVisible();
    const save = dialog.getByRole("button", { name: "Save" });
    // Nothing changed yet.
    await expect(save).toBeDisabled();
    // Cancel keeps everything as it was.
    await name.fill("Nobody");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Supervisor", exact: true })).toBeVisible();

    // From its avatar on its page; a new name and body, saved.
    await supervisorNav(page).click();
    const main = page.locator("[data-supervisor-main]");
    await main.getByRole("button", { name: "Customize Supervisor" }).click();
    await expect(dialog).toBeVisible();
    await name.fill("Ada");
    const bodies = dialog.getByRole("radiogroup", { name: "Body" }).getByRole("radio");
    await bodies.nth(1).check({ force: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog).toHaveCount(0);

    // Everywhere it appears: its row and page, with its character; its composer; Ask and the
    // Needs you dialog.
    await expect(row.getByRole("button", { name: "Ada", exact: true })).toBeVisible();
    await expect(row.locator("[data-supervisor-character-mark]")).toBeVisible();
    await expect(main.getByRole("heading", { name: "Ada" })).toBeVisible();
    // Its composer asks to message it by name, once any suggested reply is dismissed.
    const composer = main.getByRole("textbox", { name: /^Message / });
    if (await composer.getAttribute("data-suggestion")) {
      await composer.focus();
      await page.keyboard.press("Escape");
    }
    await expect(composer).toHaveAttribute("placeholder", "Message Ada");
    await overviewNav(page).click();
    const qa = page
      .locator("[data-overview-list]")
      .locator("[data-overview-needs-row]")
      .filter({ has: page.getByRole("button", { name: "Review Game QA" }) });
    await expect(qa.getByRole("button", { name: "Ask Ada" })).toBeVisible();
    await qa.getByRole("button", { name: "Review Game QA" }).click({ position: { x: 8, y: 6 } });
    const review = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(review.getByRole("textbox", { name: /^About: / })).toHaveAttribute(
      "placeholder",
      "Message Ada",
    );
    await expect(review.getByRole("button", { name: "Send to Ada" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Kept on this device across a reload.
    await page.reload();
    await expect(row.getByRole("button", { name: "Ada", exact: true })).toBeVisible();
  } finally {
    off();
    control.disconnect();
    await cleanup();
  }
});
