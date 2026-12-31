import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { expect, signedIn, test } from "./signed-in";
import { chooseProvider } from "./support/agents";
import { botLauncher } from "./support/bot-dock";
import { seedProject } from "./support/projects";

const SENTENCE = "I can check the blue button’s contrast for you.";

// The offer is only for someone with no bot, and the machine keeps the bots other tests made.
test.beforeEach(async () => {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "bot cleanup", version: "0.0.0" },
  });
  const unsubscribe = connection.subscribeWorkspace(() => undefined);
  try {
    await connection.connect();
    await expect.poll(() => connection.workspace).not.toBeNull();
    for (const agent of connection.agents.filter((a) => a.personalBot && !a.supervisor)) {
      const { outcome } = await connection.requestAgent(
        {
          kind: "edit-personal-bot",
          sessionId: agent.id,
          expectedRevision: agent.revision,
          profile: null,
        },
        crypto.randomUUID(),
      );
      expect(outcome.status).toBe("ok");
    }
  } finally {
    unsubscribe();
    connection.disconnect();
  }
});

interface Sent {
  kind: string;
  text?: string;
  profile?: { name: string; role: string };
}

/** A project chat whose agent ends its first reply with proposed next steps. */
async function reviewedChat(page: Page, directory: string, fail?: { times: number }) {
  const sent: Sent[] = [];
  await signedIn(page);
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (client) => {
    const daemon = client.connectToServer();
    client.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.type === "agent.request") {
        const { kind, text, profile } = message.operation;
        if (kind === "send" || kind === "create-personal-bot") sent.push({ kind, text, profile });
        // The daemon refuses an agent it does not have, as it would one removed meanwhile.
        if (kind === "create-personal-bot" && fail && fail.times-- > 0) {
          message.operation.provider = "missing";
          return daemon.send(JSON.stringify(message));
        }
      }
      daemon.send(raw);
    });
    daemon.onMessage((raw) => client.send(raw));
  });
  await page.goto("/");
  await seedProject(page, "Sample checkout", directory, { initialPane: "default" });
  await chooseProvider(page, "Codex");
  await expect(page.locator("[data-new-chat-starting]")).toHaveCount(0);
  return sent;
}

async function ask(page: Page) {
  await page
    .getByRole("textbox", { name: "Message Codex", exact: true })
    .fill("Review the sample checkout. NEXT-STEPS-DEMO");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
}

async function capture(page: Page, info: TestInfo, name: string) {
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.screenshot({
      path: info.outputPath(`${name}-${theme}.png`),
      animations: "disabled",
    });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("the bot button offers the agent's next step and one click makes a bot that takes it", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-bot-offer-"));
  try {
    const sent = await reviewedChat(page, directory);
    const launcher = botLauncher(page);
    // Until there is a bot the button says what it is for, and has nothing to offer yet.
    await expect(launcher).toHaveAccessibleName("New bot");
    await expect(launcher).toHaveText("New bot");
    const offer = page.locator("[data-bot-offer]");
    await expect(offer).toHaveCount(0);
    await expect(
      page
        .getByRole("navigation", { name: "Primary" })
        .getByRole("button", { name: "Manage bots" }),
    ).toHaveCount(0);

    await ask(page);
    await expect(offer).toContainText(SENTENCE);
    // The bubble never covers Send, in a narrow window or a wide one.
    const reply = page.getByRole("textbox", { name: "Message Codex", exact: true });
    await reply.fill("One more thing");
    for (const width of [1100, 1280, 1360, 1680]) {
      await page.setViewportSize({ width, height: 850 });
      await page.getByRole("button", { name: "Send message", exact: true }).click({ trial: true });
    }
    // The reply box stays at the foot of the page: the bubble rises above it instead, and the
    // button drops its label where the page has no room for it beside the composer.
    for (const width of [1280, 1360]) {
      await page.setViewportSize({ width, height: 850 });
      await expect
        .poll(async () => {
          const box = await page.locator(".agent-composer-form").boundingBox();
          return 850 - ((box?.y ?? 0) + (box?.height ?? 0));
        })
        .toBeLessThan(24);
    }
    await reply.fill("");
    const create = offer.getByRole("button", { name: "Create bot", exact: true });
    // Keyboard order: Create bot, the X, then the bot button.
    await create.focus();
    await page.keyboard.press("Tab");
    await expect(offer.getByRole("button", { name: "Close offer" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(launcher).toBeFocused();
    // The bubble sits over the button, inside the window.
    const [bubble, button] = [await offer.boundingBox(), await launcher.boundingBox()];
    if (!bubble || !button) throw new Error("No offer");
    expect(bubble.y + bubble.height).toBeLessThanOrEqual(button.y);
    expect(bubble.x + bubble.width).toBeLessThanOrEqual(button.x + button.width + 1);
    await create.focus();
    await capture(page, info, "offer");

    await create.click();
    // No form: the bot's chat opens from the same button with the job already sent.
    const chat = page
      .getByRole("complementary", { name: "Bot chats" })
      .getByRole("region", { name: "engineer", exact: true });
    await expect(chat).toBeVisible();
    await expect(page.locator("[data-new-bot]")).toHaveCount(0);
    await expect(offer).toHaveCount(0);
    await expect(chat).toContainText("Check the blue button’s contrast against AA");
    await expect(launcher).not.toHaveText("New bot");
    const made = sent.find(({ kind }) => kind === "create-personal-bot");
    expect(made?.profile).toMatchObject({ name: "engineer", role: "Software engineer" });
    const job = sent.at(-1);
    expect(job?.kind).toBe("send");
    // The job names the chat it came from, for the bot to read with its own tools.
    expect(job?.text).toMatch(
      /^Check the blue button’s contrast against AA and report the ratio\.\n\nThis follows up on my chat “.+” in Sample checkout\./,
    );
    await capture(page, info, "bot-working");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a bot that could not be made says so on the bubble with one retry", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-bot-offer-"));
  try {
    const sent = await reviewedChat(page, directory, { times: 1 });
    await ask(page);
    const offer = page.locator("[data-bot-offer]");
    await offer.getByRole("button", { name: "Create bot", exact: true }).click();
    await expect(offer).toHaveRole("alert");
    await expect(offer).toContainText("Could not make the bot.");
    await expect(offer.getByRole("button", { name: "Create bot" })).toHaveCount(0);
    await capture(page, info, "could-not-create");
    await offer.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(
      page
        .getByRole("complementary", { name: "Bot chats" })
        .getByRole("region", { name: "engineer", exact: true }),
    ).toBeVisible();
    expect(sent.filter(({ kind }) => kind === "create-personal-bot")).toHaveLength(2);
    expect(sent.filter(({ kind }) => kind === "send")).toHaveLength(2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("closing the offer closes it for good, and New bot still opens Add a bot", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const directory = await mkdtemp(join(tmpdir(), "concors-bot-offer-"));
  try {
    await reviewedChat(page, directory);
    await ask(page);
    const offer = page.locator("[data-bot-offer]");
    await expect(offer).toContainText(SENTENCE);
    await offer.getByRole("button", { name: "Close offer" }).click();
    await expect(offer).toHaveCount(0);
    await page.reload();
    const launcher = botLauncher(page);
    await expect(launcher).toHaveAccessibleName("New bot");
    await expect(page.getByText("The sample checkout mockup is ready").first()).toBeVisible();
    await expect(offer).toHaveCount(0);
    await capture(page, info, "new-bot-label");
    // Wider with its label, it still never covers Send: in a pane too narrow to hold both side by
    // side the composer ends above it.
    for (const width of [1360, 1250, 1100, 900]) {
      await page.setViewportSize({ width, height: 850 });
      await expect
        .poll(async () => {
          const send = await page
            .getByRole("button", { name: "Send message", exact: true })
            .boundingBox();
          const bots = await launcher.boundingBox();
          if (!send || !bots) return false;
          return send.x + send.width <= bots.x || send.y + send.height <= bots.y;
        })
        .toBe(true);
    }
    await page.setViewportSize({ width: 1360, height: 850 });
    await launcher.click();
    await expect(page.getByRole("dialog", { name: "Add a bot" })).toBeVisible();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
