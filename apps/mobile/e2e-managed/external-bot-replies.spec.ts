import { expect, test } from "@playwright/test";
import { signedIn } from "../../../e2e/signed-in.ts";
import { managedHost } from "../../../e2e/support/managed-host.ts";

// Reply setup in the phone app, where every control-plane call crosses the allowlisted bridge:
// both the copied prompt and the key made by hand have to send their request from there.
// A server that offers sign-in leads with the connector address and keeps both as backups; an
// older server offers the prompt first.
const shared = "https://fixture.test/api/v1/team/bot-replies/mcp";
for (const scheme of ["light", "dark"] as const)
  for (const server of ["sign-in", "older"] as const)
    for (const path of ["prompt", "key"] as const)
      test(`a connected bot sets up replies by ${path} in the phone app (${server} server, ${scheme})`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: scheme });
        await signedIn(page, undefined, undefined, { teamPilot: true });
        await managedHost(page, true);
        const space = crypto.randomUUID(),
          bot = crypto.randomUUID(),
          room = crypto.randomUUID(),
          owner = "e2e-user";
        // A server with sign-in gives each bot its own address; the key by hand uses the shared one.
        const address = `https://fixture.test/api/v1/team/bot-replies/bots/${bot}/mcp`;
        const prompt = `Set yourself up to reply in Concors as the bot "reviewer".\nFetch https://fixture.test/api/v1/team/bot-reply-setups/${"a".repeat(43)} and follow the steps it returns.`;
        let replyState = "off",
          replySetupPending = false;
        let prompts = 0,
          keys = 0;
        const messages: object[] = [];
        // Holds the prompt request open, so the buttons can be read while it runs.
        let release: () => void = () => undefined;
        const held = new Promise<void>((done) => (release = done));
        await page.route("**/api/v1/team/**", async (route) => {
          const request = route.request();
          const at = new URL(request.url()).pathname;
          const headers = {
            "access-control-allow-origin": request.headers()["origin"] ?? "http://localhost:8088",
            "access-control-allow-credentials": "true",
            "access-control-allow-methods": "GET, POST, OPTIONS",
            "access-control-allow-headers": "authorization, content-type",
          };
          const reply = (json: unknown) => route.fulfill({ headers, json });
          if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
          if (at.endsWith("/team/"))
            return reply({
              personalSpaceId: space,
              externalBots: true,
              externalReplies: true,
              externalSetup: true,
              externalReplySetup: true,
              ...(server === "sign-in" ? { externalReplySignIn: shared } : {}),
              teams: [],
              invitations: [],
              models: [],
              held: 0,
              spent: 0,
              turnReserve: 250000,
              micros: 0,
              ledger: [],
            });
          if (at.endsWith("/bots/" + bot + "/reply-setups")) {
            expect(request.method()).toBe("POST");
            if (!prompts++) await held;
            replySetupPending = true;
            return reply({ prompt });
          }
          if (at.endsWith("/bots/" + bot + "/replies")) {
            expect(request.method()).toBe("POST");
            keys++;
            // A key made by hand is a connector as far as the server can tell.
            replyState = "configured";
            return reply({
              url: shared,
              token: "1".repeat(43),
            });
          }
          if (at.endsWith("/rooms/" + room) && request.method() === "POST") {
            const body = request.postDataJSON() as { id: string; text: string; external?: string };
            // The server's rule: a message to a connected bot has to name its provider.
            if (body.external !== "devin")
              return route.fulfill({ headers, status: 403, json: { message: "Refused" } });
            const at = new Date().toISOString();
            messages.push(
              { id: body.id, userId: owner, botId: null, text: body.text, createdAt: at },
              {
                id: crypto.randomUUID(),
                userId: null,
                botId: bot,
                text: "Replies work.",
                createdAt: at,
              },
            );
            replyState = "verified";
            return reply({ id: body.id });
          }
          if (at.endsWith("/rooms/" + room))
            return reply({
              messages,
              actions: [],
              turns: [],
              external: {
                state: "ready",
                replyState,
                replySetupPending,
                ...(server === "sign-in" ? { replySignIn: address } : {}),
                sessionUrl: null,
                detail: null,
              },
            });
          return reply({
            members: [{ id: owner, name: "E2E User" }],
            bots: [
              {
                id: bot,
                name: "reviewer",
                owner,
                model: "",
                canDm: true,
                sharedWith: [],
                externalProvider: "devin",
              },
            ],
            rooms: [{ id: room, name: "reviewer", kind: "dm", people: [owner], bots: [bot] }],
            tasks: [],
            artifacts: [],
            pulls: [],
          });
        });
        await page.goto("http://localhost:8088/?view=workspaces");
        const ui = page.frameLocator('iframe[title="Concors project"]');
        const button = (name: string) => ui.getByRole("button", { name, exact: true });
        const shot = (name: string) =>
          page.screenshot({
            path: testInfo.outputPath(`phone-${scheme}-${server}-${path}-${name}.png`),
          });
        await ui.getByRole("button", { name: /^Bots(: |$)/ }).click();
        await button("reviewer").click();
        await button("Set up replies").click();
        const settings = ui.getByRole("dialog", { name: "Bot settings" });
        if (server === "sign-in") {
          await expect(settings.getByLabel("Connector address", { exact: true })).toHaveValue(
            address,
          );
          // The address shows to its end, where the bot's own id is.
          expect(
            await settings
              .getByLabel("Connector address", { exact: true })
              .evaluate(
                (field) =>
                  field.scrollWidth <= field.clientWidth &&
                  field.scrollHeight <= field.clientHeight,
              ),
          ).toBe(true);
          await shot("address");
          if (path === "key") {
            await button("Copy Connector address").click();
            await expect(
              settings.getByRole("list", { name: "Sign-in setup progress" }),
            ).toBeVisible();
          }
          // The prompt takes the address's place rather than sitting under it.
          await button("Use a prompt instead").click();
          await expect(settings.getByLabel("Connector address", { exact: true })).toHaveCount(0);
          await expect(settings.getByText("sign in and approve this bot")).toHaveCount(0);
          await shot("prompt-instead");
        }
        if (path === "prompt") {
          // With the key backup open too, only the button that was tapped says it is working.
          await button("Add the connector yourself").click();
          await settings.getByRole("button", { name: "Copy prompt", exact: true }).click();
          await expect(button("Creating prompt…")).toBeDisabled();
          await expect(button("Create reply key")).toBeDisabled();
          await expect(button("Creating key…")).toHaveCount(0);
          await shot("creating");
          release();
          const steps = settings
            .getByRole("list", { name: "Reply setup progress" })
            .getByRole("listitem");
          await expect(steps).toHaveText([
            "Prompt copied",
            "Waiting for the bot to add the connector",
            "Test reply arrives",
          ]);
          await expect(settings.getByLabel("Prompt", { exact: true })).toHaveValue(prompt);
          expect(prompts).toBe(1);
          // The icon copies this prompt again; the button says it starts a new link.
          await expect(button("Replace with a new prompt")).toBeVisible();
          await shot("waiting");
          // The link runs out unopened: the setup says so, and a new prompt starts over.
          replySetupPending = false;
          const expired = settings.getByText("This link expired. Copy a new prompt.");
          await expect(expired).toBeVisible();
          await expect(steps).toHaveCount(0);
          await shot("expired");
          await settings.getByRole("button", { name: "Copy a new prompt", exact: true }).click();
          await expect(expired).toHaveCount(0);
          await expect(steps.nth(1)).toHaveText("Waiting for the bot to add the connector");
          replyState = "configured";
          replySetupPending = false;
          await expect(steps.nth(1)).toHaveText("Bot added the connector");
          await shot("added");
          expect(keys).toBe(0);
          // The test reply, sent from the phone, is what marks replies connected.
          await button("Close bot settings").click();
          const input = ui.getByPlaceholder("Message @reviewer");
          await input.fill("Are replies working?");
          await input.press("Enter");
          await expect(ui.getByText("Replies work.")).toBeVisible();
          await expect(ui.getByText("Devin · Replies connected")).toBeVisible();
          await shot("connected");
        } else {
          // Started by address and then by prompt, the key by hand ticks off neither's steps.
          if (server === "sign-in")
            await settings.getByRole("button", { name: "Copy prompt", exact: true }).click();
          await button("Add the connector yourself").click();
          await button("Create reply key").click();
          await expect(settings.getByLabel("MCP URL", { exact: true })).toHaveValue(shared);
          expect(keys).toBe(1);
          expect(prompts).toBe(server === "sign-in" ? 1 : 0);
          await expect(settings.getByRole("list")).toHaveCount(0);
          await expect(settings.getByText("Bot added the connector")).toHaveCount(0);
          await expect(settings.getByText("Approved in Concors")).toHaveCount(0);
          await shot("key");
        }
        await expect(
          ui.getByText("This account feature is not available on mobile yet"),
        ).toHaveCount(0);
      });
