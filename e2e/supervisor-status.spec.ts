import type { Locator, Page } from "@playwright/test";
import { DaemonConnection, describeDaemonEndpoint } from "../packages/daemon-client/src/index.ts";
import { test, expect, signedIn } from "./signed-in.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

const url = "ws://127.0.0.1:7429/ws";

/** A connection of the spec's own, which leaves every answer to the page. */
async function connect() {
  const control = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "status message", version: "0.0.0" },
  });
  const off = control.subscribeWorkspace(() => undefined);
  await control.connect();
  await expect.poll(() => control.workspace).not.toBeNull();
  return {
    control,
    agent: (id: string) => control.agents.find((a) => a.id === id),
    send: async (sessionId: string, text: string) => {
      const sent = await control.requestAgent(
        { kind: "send", sessionId, text },
        crypto.randomUUID(),
      );
      expect(sent.outcome.status).toBe("ok");
    },
    close: () => {
      off();
      control.disconnect();
    },
  };
}

/** Drawn as Overview's List group headers: medium, in the foreground colour, 13px. */
async function expectHeaderStyle(heading: Locator) {
  await expect(heading).toHaveCSS("font-size", "13px");
  await expect(heading).toHaveCSS("font-weight", "500");
  const [color, foreground] = await heading.evaluate((node) => {
    const probe = document.createElement("span");
    probe.className = "text-foreground";
    node.append(probe);
    const colors = [getComputedStyle(node).color, getComputedStyle(probe).color];
    probe.remove();
    return colors;
  });
  expect(color).toBe(foreground);
}

/** "Allow N" in a "need you" section, N its items picked to allow; returns N. */
async function expectAllowCount(needYou: Locator) {
  const picks = await needYou.locator("[data-supervisor-pick]").allTextContents();
  const safe = picks.filter((text) => text.startsWith("My pick: allow.")).length;
  expect(safe).toBeGreaterThan(0);
  await expect(needYou.locator("[data-allow-all]")).toHaveText(`Allow ${safe}`);
  return safe;
}

/** Overview with the Supervisor's popup open over it. */
async function openPopup(page: Page) {
  await signedIn(page, undefined, undefined, { supervisorLanding: true });
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("concors.supervisor-open", "open"));
  await page.reload();
  const popup = page.locator("[data-supervisor-popup]");
  await expect(popup).toBeVisible();
  return popup;
}

test("opening the Supervisor posts one status message with its picks, and answers nothing", async ({
  page,
}) => {
  test.setTimeout(150_000);
  // Supervisor sends the fixture's chats their work, so it watches them; the fixture has looked.
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    // New since the last look: a push to the remote, which the rules make the person's call.
    await daemon.send(cleanup.notes, "Please approve the push");
    await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("needs_input");

    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    // The message this open posted: the one that lists this spec's push.
    const status = log
      .locator("[data-status-message]")
      .filter({
        has: page.locator(
          `[data-status-group="your-call"] [data-status-session="${cleanup.notes}"]`,
        ),
      })
      .last();
    await expect(status).toBeVisible({ timeout: 20_000 });
    // Headings with their counts, as Overview's List group headers, then numbered one-sentence
    // items.
    const needYou = status.locator('[data-status-group="need-you"]');
    const yourCall = status.locator('[data-status-group="your-call"]');
    await expect(needYou.getByRole("heading")).toHaveText(/^\d+ needs? you$/);
    await expect(yourCall.getByRole("heading")).toHaveText(/^\d+ needs? your call$/);
    await expectHeaderStyle(needYou.getByRole("heading"));
    await expectHeaderStyle(yourCall.getByRole("heading"));
    // "need you"'s count is the yellow pill the List gives Needs you.
    await expect(needYou.getByRole("heading").locator("[data-needs-you-count]")).toBeVisible();
    await expect(yourCall.getByRole("heading").locator("[data-needs-you-count]")).toHaveCount(0);
    const qa = needYou.getByRole("article", { name: "Game QA wants to run pnpm test." });
    await expect(qa.locator("[data-status-number]")).toHaveText(/^\d+\.$/);
    await expect(qa.locator("[data-status-text]")).toHaveText("Wants to run pnpm test.");
    // The pick and its reason are one muted line.
    await expect(qa.locator("[data-supervisor-pick]")).toHaveText(
      "My pick: allow. It only runs a check in its workspace.",
    );
    await expect(qa.locator("[data-status-why]")).toHaveCount(0);
    // The risky one says why and what to do, and is never picked to allow.
    const push = yourCall.getByRole("article", {
      name: "Release editor wants to run git push origin main.",
    });
    await expect(push.locator("[data-supervisor-pick]")).toHaveText(
      "My pick: decline. It changes git history or the remote, so check the branch before you answer.",
    );
    await expect(push.locator("[data-status-why]")).toHaveCount(0);
    // "Allow N" ends the "need you" section, N the safe approvals it lists.
    await expectAllowCount(needYou);
    await expect(yourCall.locator("[data-allow-all]")).toHaveCount(0);
    // Only 12px and 13px type, as every Supervisor update (the List's yellow count pill aside).
    const sizes = await status.evaluate((root) => {
      const found = new Set<string>();
      for (const node of [root, ...root.querySelectorAll("*")])
        if (
          !node.closest("[data-needs-you-count]") &&
          [...node.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim())
        )
          found.add(getComputedStyle(node).fontSize);
      return [...found];
    });
    expect(sizes.every((size) => ["12px", "13px"].includes(size))).toBe(true);
    await page.screenshot({ path: test.info().outputPath("status-message.png") });

    // An item opens as an open Overview row: what it asks shown at once, its answers in outline
    // with the pick's subtle emphasis.
    await qa.locator("[data-status-text]").click();
    const body = qa.locator("[data-status-body]");
    await expect(body.locator("pre")).toHaveText("pnpm test");
    await expect(body.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    await expect(body.getByRole("button", { name: "Decline", exact: true })).toHaveAttribute(
      "data-variant",
      "outline",
    );
    // The waiting item in the timeline shows the same pick.
    const waiting = log.getByRole("article", { name: /Game QA needs your approval/ }).last();
    await expect(waiting.locator("[data-supervisor-pick]")).toHaveText("My pick: allow");

    // Nothing was answered for the person.
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);

    // Closed and opened again with nothing new, and a few seconds later: no second message.
    const messages = await log.locator("[data-status-message]").count();
    const button = page.locator("[data-supervisor-button]");
    await button.click();
    await expect(popup).toBeHidden();
    await button.click();
    await expect(popup).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(log.locator("[data-status-message]")).toHaveCount(messages);
    // Asking what is going on posts it again, at once.
    const composer = popup.getByRole("textbox", { name: /Message|Reply/ }).first();
    await composer.fill("What's going on?");
    await composer.press("Enter");
    await expect(log.locator("[data-status-message]")).toHaveCount(messages + 1, {
      timeout: 20_000,
    });
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("the pick shows in the open List row and the Needs you dialog", async ({ page }) => {
  test.setTimeout(120_000);
  const cleanup = await seedSupervisorWorkspaces(url, { delegate: false });
  const daemon = await connect();
  try {
    await daemon.send(cleanup.tests, "Please approve the test command");
    await expect.poll(() => daemon.agent(cleanup.tests)?.status).toBe("needs_input");
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const needsYou = page
      .locator("[data-overview-list]")
      .getByRole("region", { name: "Needs you" });
    const row = needsYou.locator("[data-overview-needs-row]").filter({
      has: page.getByRole("button", { name: "Review Game QA" }),
    });
    await row.getByRole("button", { name: "Review Game QA" }).click({ position: { x: 8, y: 6 } });
    await expect(row.locator("[data-supervisor-pick]")).toHaveText("My pick: allow", {
      timeout: 20_000,
    });
    await expect(row.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-picked",
      "true",
    );
    // The Board's card opens the dialog, which says it too.
    await page
      .getByRole("tablist", { name: "Overview view" })
      .getByRole("tab", { name: "Board" })
      .click();
    const column = page.locator('[data-board-column="Needs you"]');
    await column
      .locator("[data-overview-needs-row]")
      .filter({ hasText: "Game QA" })
      .getByRole("button", { name: "Review Game QA" })
      .click({ position: { x: 8, y: 6 } });
    const dialog = page.getByRole("dialog", { name: "Review Needs you item" });
    await expect(dialog.locator("[data-supervisor-pick]")).toHaveText("My pick: allow");
    await expect(dialog.getByRole("button", { name: "Allow once", exact: true })).toHaveAttribute(
      "data-picked",
      "true",
    );
    // Nothing answered it.
    expect(daemon.agent(cleanup.tests)?.pending).toHaveLength(1);
  } finally {
    daemon.close();
    await cleanup();
  }
});

test("Allow all answers only the safe approvals the message listed, and leaves the rest", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const cleanup = await seedSupervisorWorkspaces(url);
  const daemon = await connect();
  try {
    await daemon.send(cleanup.notes, "Please approve the push");
    await expect.poll(() => daemon.agent(cleanup.notes)?.status).toBe("needs_input");
    const popup = await openPopup(page);
    const log = popup.getByRole("log", { name: "Chat timeline" });
    // The message this open posted: the one that lists this spec's push.
    const status = log
      .locator("[data-status-message]")
      .filter({
        has: page.locator(
          `[data-status-group="your-call"] [data-status-session="${cleanup.notes}"]`,
        ),
      })
      .last();
    const qa = status.getByRole("article", { name: "Game QA wants to run pnpm test." });
    await expect(qa).toBeVisible({ timeout: 20_000 });
    // HUD polish asks for approval only after the message: it is not in it.
    await daemon.control.requestAgent(
      { kind: "interrupt", sessionId: cleanup.ui, turnId: daemon.agent(cleanup.ui)?.turnId ?? "" },
      crypto.randomUUID(),
    );
    await expect.poll(() => daemon.agent(cleanup.ui)?.status).not.toBe("working");
    await daemon.send(cleanup.ui, "Please approve the lint");
    await expect.poll(() => daemon.agent(cleanup.ui)?.pending.length).toBe(1);

    const needYou = status.locator('[data-status-group="need-you"]');
    const safe = await expectAllowCount(needYou);
    await needYou.getByRole("button", { name: `Allow ${safe}`, exact: true }).click();
    // What it did takes the button's place, at the end of the "need you" section.
    await expect(needYou.locator("[data-allow-all-result]")).toHaveText(
      new RegExp(`^Allowed ${safe}\\.`),
    );
    await expect(status.locator("[data-allow-all]")).toHaveCount(0);
    await expect(qa.getByText("Allowed", { exact: true })).toBeVisible();
    await expect.poll(() => daemon.agent(cleanup.tests)?.pending.length).toBe(0);
    // The risky push and the later approval still wait on the person.
    expect(daemon.agent(cleanup.notes)?.pending).toHaveLength(1);
    expect(daemon.agent(cleanup.ui)?.pending).toHaveLength(1);
    // And the push is recorded as left for them, with why: one compact row, the waiting mark,
    // "Workspace / Chat", then the request and why, muted. No pick, nothing to open.
    const left = log.locator("[data-left-for-you]").last();
    await expect(left.getByRole("heading")).toHaveText("Left for you");
    await expectHeaderStyle(left.getByRole("heading"));
    const row = left.getByRole("article", {
      name: "Release editor wants to run git push origin main.",
    });
    await expect(row.locator("[data-left-line]")).toHaveText(
      "git push origin main. It changes git history or the remote, so check the branch before you answer.",
    );
    await expect(
      row.locator("[data-supervisor-pick], [data-status-body], button[aria-expanded]"),
    ).toHaveCount(0);
    await expect(row.locator("[data-left-line]")).toHaveCSS("font-size", "12px");
  } finally {
    daemon.close();
    await cleanup();
  }
});
