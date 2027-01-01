import { expect, test } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

// The phone app reaches the control plane only through its allowlisted bridge, so the copied
// prompt has to work there too: the desktop web build at phone width does not prove it.
for (const scheme of ["light", "dark"] as const)
  test(`a copied prompt connects Devin from the phone app (${scheme})`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme: scheme });
    await signedIn(page, undefined, undefined, { teamPilot: true });
    await managedHost(page, true);
    const space = crypto.randomUUID(),
      bot = crypto.randomUUID(),
      room = crypto.randomUUID(),
      setup = crypto.randomUUID(),
      owner = "e2e-user";
    const prompt = `Connect yourself to Concors as the bot "devin".\nFetch https://fixture.test/api/v1/team/bot-setups/${"a".repeat(43)} and follow the steps it returns.`;
    let state = "waiting";
    const started: unknown[] = [];
    const polled: string[] = [];
    const messages: object[] = [];
    await page.route("**/api/v1/team/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const headers = {
        "access-control-allow-origin": request.headers()["origin"] ?? "http://localhost:8088",
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
        "access-control-allow-headers": "authorization, content-type",
      };
      const reply = (json: unknown) => route.fulfill({ headers, json });
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (path.endsWith("/team/"))
        return reply({
          personalSpaceId: space,
          externalBots: true,
          externalReplies: true,
          externalSetup: true,
          teams: [],
          invitations: [],
          models: [],
          held: 0,
          spent: 0,
          turnReserve: 250000,
          micros: 0,
          ledger: [],
        });
      if (path.endsWith("/bot-setups")) {
        started.push(request.postDataJSON());
        return reply({ id: setup, prompt });
      }
      if (path.endsWith("/bot-setups/" + setup)) {
        polled.push(request.method());
        return reply({
          id: setup,
          state,
          detail: null,
          botId: state === "connected" ? bot : null,
        });
      }
      if (path.endsWith("/commands")) return reply({ id: room });
      if (path.endsWith("/rooms/" + room) && request.method() === "POST") {
        const body = request.postDataJSON() as { id: string; text: string; external?: string };
        // The server's rule: a message to a connected bot has to name its provider.
        if (body.external !== "devin")
          return route.fulfill({
            headers,
            status: 403,
            json: {
              message: "Use a current Concors client to send a private message to an external bot",
            },
          });
        messages.push({
          id: body.id,
          userId: owner,
          botId: null,
          text: body.text,
          createdAt: new Date().toISOString(),
        });
        return reply({ id: body.id });
      }
      if (path.endsWith("/rooms/" + room))
        return reply({
          messages,
          actions: [],
          turns: [],
          external: { state: "ready", replyState: "off", sessionUrl: null, detail: null },
        });
      const connected = state === "connected";
      return reply({
        members: [{ id: owner, name: "E2E User" }],
        bots: connected
          ? [
              {
                id: bot,
                name: "devin",
                owner,
                model: "",
                canDm: true,
                sharedWith: [],
                externalProvider: "devin",
              },
            ]
          : [],
        rooms: connected
          ? [{ id: room, name: "devin", kind: "dm", people: [owner], bots: [bot] }]
          : [],
        tasks: [],
        artifacts: [],
        pulls: [],
      });
    });
    await page.goto("http://localhost:8088/?view=workspaces");
    const ui = page.frameLocator('iframe[title="Concors project"]');
    const button = (name: string) => ui.getByRole("button", { name, exact: true });
    await ui.getByRole("button", { name: /^Bots(: |$)/ }).click();
    await button("New bot").click();
    const dialog = ui.locator("[data-new-bot]");
    // Devin is chosen under "Connect your bots", and has no "Runs on": it runs on its own service.
    await dialog.getByRole("radio", { name: "Connect your bots", exact: true }).click();
    await dialog.getByRole("button", { name: "Devin", exact: true }).click();
    await expect(dialog.getByRole("radiogroup", { name: "Runs on" })).toHaveCount(0);
    await expect(dialog.getByRole("heading", { name: "Connect Devin" })).toBeVisible();
    await expect(button("Paste a webhook instead")).toBeVisible();
    // No template and no avatar to pick: a connected bot wears its provider's mark.
    await expect(ui.getByRole("group", { name: "Templates" })).toHaveCount(0);
    await expect(dialog.getByRole("radiogroup", { name: "Customize avatar" })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`phone-${scheme}-before-copy.png`) });
    await dialog.getByRole("button", { name: "Copy prompt", exact: true }).click();
    const steps = dialog.getByRole("list", { name: "Connection progress" });
    await expect(steps.getByRole("listitem").nth(1)).toHaveText(
      "Waiting for the bot to open the link",
    );
    expect(started).toEqual([{ provider: "devin", name: "devin", appearance: { mark: "devin" } }]);
    // The box says what the prompt is and never runs past the phone's width.
    const box = dialog.getByLabel("Prompt", { exact: true });
    await expect(box).toContainText(prompt.split("\n")[0] ?? "");
    expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    // The phone's host copies for the page. Where it cannot, the page hears of it: the whole
    // prompt is there to select and the first step does not claim a copy.
    const refuse = (refused: boolean) =>
      page.evaluate((refused) => {
        const held = window as unknown as { writeText?: Clipboard["writeText"] };
        held.writeText ??= navigator.clipboard.writeText.bind(navigator.clipboard);
        const write = held.writeText;
        navigator.clipboard.writeText = refused
          ? () => Promise.reject(new DOMException("Denied", "NotAllowedError"))
          : write;
        document.execCommand = () => !refused;
      }, refused);
    await refuse(true);
    await dialog.getByRole("button", { name: "Copy prompt", exact: true }).click();
    await expect(dialog.getByText(/Copying did not work here/)).toBeVisible();
    await expect(steps).toContainText("Prompt ready");
    await expect(box).toHaveText(prompt);
    expect(await box.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await refuse(false);
    await dialog.getByRole("button", { name: "Copy prompt", exact: true }).click();
    await expect(steps).toContainText("Prompt copied");
    const renew = dialog.getByRole("button", { name: "Get a new prompt", exact: true });
    await expect(renew).toBeInViewport({ ratio: 1 });
    // It is part of the help line: no taller than a line of it, so the text is not split in two.
    expect((await renew.boundingBox())?.height).toBeLessThan(24);
    // A tap that lands a little under the words still reaches it.
    expect(
      await renew.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom + 8));
      }),
    ).toBe(true);
    await expect.poll(() => polled).toContain("GET");
    await page.screenshot({ path: testInfo.outputPath(`phone-${scheme}-after-copy.png`) });
    state = "connected";
    await expect(ui.getByPlaceholder("Message @devin")).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath(`phone-${scheme}-connected.png`) });
    // A message from the phone reaches the connected bot.
    const input = ui.getByPlaceholder("Message @devin");
    await input.fill("Are you there?");
    await input.press("Enter");
    await expect.poll(() => messages.length).toBe(1);
    await expect(ui.getByText("Are you there?")).toBeVisible();
    await expect(ui.getByText("Use a current Concors client")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`phone-${scheme}-sent.png`) });
  });
