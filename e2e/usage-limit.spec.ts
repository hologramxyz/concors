import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedProject } from "./support/projects.ts";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import type { ProviderOperation } from "../packages/protocol/src/index.ts";
import { chooseProvider } from "./support/agents.ts";

test("a chat that hits its plan limit offers to switch the machine to another account", async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), "concors-usage-limit-"));
  const daemon = new DaemonConnection({
    endpoint: describeDaemonEndpoint("ws://127.0.0.1:7429/ws"),
    client: { kind: "test", name: "usage limit fixture", version: "0.0.0" },
  });
  const provider = async (operation: ProviderOperation) => {
    const result = await daemon.requestProvider(operation, crypto.randomUUID());
    if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
    return result.outcome;
  };
  // The fixture daemon cannot complete a real sign-in, so the page is told this one has.
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    const accountReads = new Set<string>();
    socket.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (
        event.type === "provider.request" &&
        event.operation.kind === "account" &&
        event.operation.id === "codex-limit-work"
      )
        accountReads.add(event.requestId);
      server.send(raw);
    });
    server.onMessage((raw) => {
      const event = JSON.parse(String(raw));
      if (accountReads.delete(event.requestId) && event.outcome.status === "ok") {
        event.outcome.account = {
          ...event.outcome.account,
          status: "connected",
          label: "work@example.test",
        };
        socket.send(JSON.stringify(event));
      } else socket.send(raw);
    });
  });
  const unsubscribe = daemon.subscribeWorkspace(() => undefined);
  try {
    await daemon.connect();
    await expect.poll(() => daemon.workspace).not.toBeNull();
    const { revision } = await provider({ kind: "list" });
    await provider({
      kind: "save",
      expectedRevision: revision,
      config: {
        id: "codex-limit-work",
        label: "ChatGPT — Work",
        engine: "codex",
        enabled: true,
        command: ["codex"],
        subscription: { nickname: "Work" },
      },
    });

    await signedIn(page);
    await page.goto("/");
    await seedProject(page, "Usage limit", directory);
    await page.getByRole("button", { name: "New tab options", exact: true }).click();
    await page.getByRole("menuitem", { name: "New chat", exact: true }).click();
    await chooseProvider(page);
    const composer = page.getByRole("textbox", { name: "Message Codex" });
    await composer.fill("primitive-usage-limit");
    await composer.press("Enter");

    const prompt = page.getByRole("region", { name: "Usage limit", exact: true });
    await expect(prompt).toContainText("This ChatGPT account reached its usage limit");
    // The other account shows how much room it has before anyone picks it.
    await expect(prompt).toContainText("work@example.test");

    // The limit can also arrive while a turn waits for an answer. The notice stays on top, then
    // what the turn is doing, what is queued, and the question on the composer.
    await composer.fill("approve command limit-reached");
    await composer.press("Enter");
    const allow = page.getByRole("button", { name: "Allow once", exact: true });
    await expect(allow).toBeVisible();
    // The follow-up is shown above the question on its way into the queue too, so the question
    // stays on the composer throughout.
    await page.evaluate(() => {
      const edge = (of: string, side: "top" | "bottom") =>
        document.querySelector(of)?.getBoundingClientRect()[side] ?? Number.NaN;
      const gap = () =>
        edge(".agent-composer-form", "top") - edge("[data-pending-input]", "bottom");
      const held = ((window as unknown as { questionGap: number[] }).questionGap = [gap()]);
      const watch = () => {
        held.push(gap());
        if (held.length < 120) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await composer.fill("queued follow-up");
    await composer.press("ControlOrMeta+Enter");
    const queued = page.locator("[data-composer-queue]");
    await expect(queued).toContainText("queued follow-up");
    const gaps = await page.evaluate(
      () => (window as unknown as { questionGap: number[] }).questionGap,
    );
    expect(Math.max(...gaps)).toBe(gaps[0]);
    await expect(prompt).toBeVisible();
    const place = async (target: typeof prompt) => {
      const found = await target.boundingBox();
      if (!found) throw new Error("not on screen");
      return found;
    };
    // The queued row slides in, so the places are read again until everything has settled.
    await expect(async () => {
      const [notice, status, row, question, form] = await Promise.all([
        place(prompt),
        place(page.locator("[data-live-line]")),
        place(queued),
        place(page.locator("[data-pending-input]")),
        place(page.locator(".agent-composer-form")),
      ]);
      expect(notice.y + notice.height).toBeLessThanOrEqual(status.y);
      expect(status.y + status.height).toBeLessThanOrEqual(row.y);
      expect(row.y + row.height).toBeLessThanOrEqual(question.y);
      expect(question.y + question.height).toBeLessThanOrEqual(form.y);
    }).toPass();
    await queued.getByRole("button", { name: "Remove queued message" }).click();
    await expect(queued).toHaveCount(0);
    await allow.click();
    await expect(allow).toHaveCount(0);
    // Approving completes that turn successfully. Only a turn the limit actually
    // stopped should resume when the active subscription changes.
    await expect(page.locator("[data-live-line]")).toHaveCount(0);
    await composer.fill("primitive-usage-limit");
    await composer.press("Enter");
    await expect(prompt).toContainText("This ChatGPT account reached its usage limit");

    await expect(prompt).toContainText("Work, Weekly Fable 91%, Session 42%");
    // The fixture's account reads as signed out; the request to connect one waits for the notice.
    const connect = page.getByText("Use your account on this machine.");
    await expect(connect).toBeHidden();
    // Dismissing the notice brings it back, so someone signed out can still sign in.
    await prompt.getByRole("button", { name: "Dismiss usage limit" }).click();
    await expect(connect).toBeVisible();
    await page.reload();
    await expect(prompt).toBeVisible();
    await expect(connect).toBeHidden();
    // The limit is told by the reply and this notice, not also as the chat's error line.
    await expect(page.getByRole("alert")).toHaveCount(0);
    await prompt.getByRole("button", { name: /^Switch to work@example\.test, Work/ }).click();

    // The machine now runs on that account, and the limit went with the old one.
    await expect(prompt).toHaveCount(0);
    const { providers } = await provider({ kind: "list" });
    expect(providers.find((p) => p.id === "codex-limit-work")?.active).toBe(true);
    // The stopped chat carries on there without being asked again.
    await expect(page.getByText("Continue from where you stopped.")).toBeVisible();
  } finally {
    // The fixture daemon is shared by the whole run; leave it on its default account.
    const { revision } = await provider({ kind: "list" }).catch(() => ({ revision: -1 }));
    if (revision >= 0)
      await provider({ kind: "remove", id: "codex-limit-work", expectedRevision: revision }).catch(
        () => undefined,
      );
    unsubscribe();
    daemon.disconnect();
    await rm(directory, { recursive: true, force: true });
  }
});
