import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { signedIn } from "../signed-in.ts";

/**
 * The bots demo video, one continuous take of the story the demo daemon (`daemon.ts`) plays:
 * three bots made, a workspace added, the Supervisor splitting a day's work, approvals answered
 * from its chat, its Needs you review and the Kanban, and a summary at the end. See
 * `playwright.config.ts` beside it for how to record it.
 */
const out = join(import.meta.dirname, "../../screens/supervisor-bots/demo");
/** Set to a folder to save a screenshot at each step while working on the script. */
const shots = process.env["DEMO_SHOTS"];
const DAEMON = "http://127.0.0.1:7449";
/** The pause after each step, so the viewer can take it in. */
const BEAT = 1500;

test.use({ video: { mode: "on", size: { width: 1440, height: 900 } } });

test("bots demo", async ({ page }, info) => {
  test.setTimeout(8 * 60_000);
  // The video starts with the page, blank until the daemon is up and the app loads; the take is
  // cut to begin at the welcome.
  const opened = Date.now();
  const theme = info.project.name === "light" ? "light" : "dark";
  const daemon = await startDaemon();
  try {
    await story(page, theme, opened);
  } finally {
    await daemon();
  }
});

/** A fresh demo daemon for one take; the returned function stops it. */
async function startDaemon() {
  const child = spawn(process.execPath, [join(import.meta.dirname, "daemon.ts")], {
    env: { ...process.env, CONCORS_E2E_UI_ORIGIN: "http://localhost:1449" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  await expect
    .poll(
      () =>
        fetch(`${DAEMON}/health`).then(
          (r) => r.ok,
          () => false,
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
  return async () => {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await exited;
  };
}

async function story(page: Page, theme: "dark" | "light", opened: number) {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    // Launch notices the story has no part for: the iOS card, and the sound that a headless
    // browser cannot play (whose failure would put a notice on screen).
    localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
    localStorage.setItem(
      "concors.notifications.v2",
      JSON.stringify({ sound: false, desktop: false }),
    );
  });
  await page.addInitScript(cursorOverlay);
  await signedIn(page, "Dekid", undefined, { supervisorLanding: true });
  const demo = new Demo(page, theme);
  const supervisor = page.getByTestId("supervisor-page");
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  const bots = sidebar.getByRole("region", { name: "Bots" });
  const log = supervisor.getByRole("log", { name: "Chat timeline" });
  const composer = supervisor.getByRole("textbox", { name: /^Message / });
  const views = page.getByRole("tablist", { name: "Supervisor view" });
  const column = (name: string) => page.locator(`[data-board-column="${name}"]`);

  // 1. The Supervisor alone, with its welcome.
  await page.goto("/");
  await expect(supervisor.getByText(/^Hi, I'm your Supervisor/)).toBeVisible({ timeout: 30_000 });
  // The page opened a moment before the test began.
  const lead = (Date.now() - opened) / 1000 + 0.6;
  await page.mouse.move(820, 620);
  await demo.beat("01-welcome", 3500);

  // 2. Three bots, each from the "+" with its role chip.
  for (const [name, role] of [
    ["Builder", "Engineer"],
    ["Checker", "Reviewer"],
    ["Scribe", "Writer"],
  ] as const) {
    await demo.click(page.getByRole("button", { name: "New bot", exact: true }));
    const dialog = page.getByRole("dialog", { name: "New bot" });
    await demo.type(dialog.getByRole("textbox", { name: "Name", exact: true }), name);
    await demo.click(dialog.getByRole("group", { name: "Role choices" }).getByText(role));
    await demo.click(dialog.getByRole("button", { name: "Create", exact: true }));
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();
    await demo.beat(`02-bot-${name}`);
  }

  // 3. The workspace, opened from its folder.
  await demo.click(page.getByRole("button", { name: "Open workspace menu", exact: true }));
  await demo.click(page.getByRole("menuitem", { name: "Open folder", exact: true }));
  const folders = page.getByRole("dialog", { name: "Open folder" });
  await demo.click(folders.getByText("agent-sandbox-demo", { exact: true }));
  await expect(folders.getByText(/^Open .*agent-sandbox-demo$/)).toBeVisible();
  await demo.click(folders.getByRole("button", { name: "Open folder", exact: true }));
  await expect(folders).toHaveCount(0);
  // Opening a folder starts an empty chat there; the story's chats come from the bots.
  const empty = page.getByRole("button", { name: /^Close/ }).last();
  await demo.click(empty);
  await demo.beat("03-workspace");

  // 4. The day's work, typed to the Supervisor.
  await demo.click(bots.getByRole("button", { name: "Supervisor", exact: true }));
  await expect(composer).toBeVisible();
  await demo.click(composer);
  await demo.type(
    composer,
    "We're shipping a small update to agent-sandbox-demo today. Split it across the team and don't do the work yourself. Ask Builder to fix the total bug in cart.js so the tests pass, and when Builder is done, it should ask Checker to review the change. Ask Scribe to write a README for the project, but Scribe should ask me first whether I want it short or detailed. Track everything and tell me when something needs me.",
    38,
  );
  await demo.beat("04-typed", 1200);
  await demo.click(supervisor.getByRole("button", { name: "Send message", exact: true }));

  // 5. It hands the work out; the bots' chats appear under the workspace.
  await expect(log).toContainText("I handed the work to Builder and Scribe", { timeout: 30_000 });
  const fixRow = sidebar.locator("[data-agent-id]", { hasText: "Fix cart total" });
  const readmeRow = sidebar.locator("[data-agent-id]", { hasText: "Write README" });
  await expect(fixRow.locator('[data-chat-owner="Builder"]')).toBeVisible({ timeout: 30_000 });
  await expect(readmeRow.locator('[data-chat-owner="Scribe"]')).toBeVisible({ timeout: 30_000 });
  await demo.beat("05-handed", 4000);

  // 6. Builder's chat asks three times: the test run from its row, the edit from the Needs you
  // review with its explanation, the second test run from its row again.
  const asks = log.getByRole("article", {
    name: "Fix cart total needs your approval",
    exact: true,
  });
  await expect(asks).toBeVisible({ timeout: 30_000 });
  await expect(asks).toContainText("node --test");
  await demo.beat("06-run-tests", 2500);
  await demo.click(asks.getByRole("button", { name: "Allow once", exact: true }));
  await expect(asks).toContainText("cart.js", { timeout: 30_000 });
  await demo.beat("06-edit-row", 2500);
  const needsYou = page.locator("[data-bot-header] [data-bot-needs-you]");
  await expect(needsYou).toBeVisible();
  await demo.click(needsYou);
  const review = page.getByRole("dialog", { name: "Review Needs you item" });
  await expect(review).toContainText("ignores each item's quantity", { timeout: 15_000 });
  await demo.beat("06-review", 5000);
  await demo.click(review.getByRole("button", { name: "Allow once", exact: true }));
  await expect(review).toHaveCount(0);
  await expect(asks).toContainText("node --test", { timeout: 30_000 });
  await demo.beat("06-run-again", 2000);
  await demo.click(asks.getByRole("button", { name: "Allow once", exact: true }));
  await expect(asks).toHaveCount(0);
  await expect(log.locator('article[data-answered="Allowed once"]').first()).toBeVisible();
  await demo.beat("06-answered", 3000);

  // 7. The Kanban: Builder's hand-off to Checker in progress, Scribe's question needing you.
  await release("scribe-ask");
  await demo.click(views.getByRole("tab", { name: /^Kanban/ }));
  await expect(
    column("In progress").locator("[data-board-card]", { hasText: "Checker" }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    column("Needs you").locator("[data-board-card]", {
      hasText: "Should the README be short or detailed?",
    }),
  ).toBeVisible({ timeout: 30_000 });
  await demo.beat("07-board", 5000);

  // 8. Back in the chat: what everyone is doing, and how to answer Scribe.
  await demo.click(views.getByRole("tab", { name: /^Chat/ }));
  await demo.click(composer);
  await demo.type(composer, "What is everyone doing?");
  await demo.click(supervisor.getByRole("button", { name: "Send message", exact: true }));
  await expect(log).toContainText("Here's the team", { timeout: 30_000 });
  await demo.beat("08-team", 4500);
  await demo.click(composer);
  await demo.type(composer, "@Scri");
  await demo.click(
    page.getByRole("listbox", { name: "Mention" }).getByRole("option", { name: "Scribe" }),
  );
  await demo.type(composer, "how should I reply?");
  await demo.click(supervisor.getByRole("button", { name: "Send message", exact: true }));
  await expect(log).toContainText("I'd answer Short", { timeout: 30_000 });
  await demo.beat("08-recommend", 4500);

  // 9. On the Kanban, Short answers Scribe; its README write is allowed from the card.
  await demo.click(views.getByRole("tab", { name: /^Kanban/ }));
  const question = column("Needs you").locator("[data-board-card]", {
    hasText: "Should the README be short or detailed?",
  });
  await demo.click(question.getByRole("button", { name: "Answer", exact: true }));
  await expect(review.getByRole("heading")).toHaveText("Should the README be short or detailed?");
  await demo.beat("09-question", 2000);
  await demo.click(review.getByRole("radio", { name: /Short/ }));
  await demo.click(review.getByRole("button", { name: "Submit answer" }));
  await expect(question).toHaveCount(0, { timeout: 15_000 });
  if (await review.count()) await page.keyboard.press("Escape");
  const write = column("Needs you").locator("[data-board-card]", { hasText: "README.md" });
  await expect(write).toBeVisible({ timeout: 30_000 });
  await demo.beat("09-write", 2500);
  await demo.click(write.getByRole("button", { name: "Allow once", exact: true }));
  await expect(write).toHaveCount(0, { timeout: 15_000 });
  await demo.beat("09-allowed");

  // 10. Checker's review comes back; everything ends in Done.
  await release("checker-review");
  await expect(column("Done").locator("[data-board-card]", { hasText: "Checker" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(column("In progress").locator("[data-board-card]")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(column("Needs you").locator("[data-board-card]")).toHaveCount(0);
  await demo.beat("10-done", 5000);

  // 11. The day, summed up.
  await demo.click(views.getByRole("tab", { name: /^Chat/ }));
  await demo.click(composer);
  await demo.type(composer, "Summarise what the team did today.");
  await demo.click(supervisor.getByRole("button", { name: "Send message", exact: true }));
  await expect(log).toContainText("wrote a short", { timeout: 30_000 });
  await demo.beat("11-summary", 6000);

  // 12. A bot's row menu: Edit and Delete.
  const scribe = bots.getByRole("button", { name: "Scribe", exact: true });
  const id = await scribe.getAttribute("data-bot-id");
  await demo.click(page.locator(`[data-bot-row="${id}"]`), "right");
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Edit", "Delete"]);
  await demo.beat("12-menu", 3000);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await demo.beat("12-end", 2000);

  // The take, saved where the story's screenshots are.
  const video = page.video();
  await page.close();
  if (!video) throw new Error("No video was recorded");
  mkdirSync(out, { recursive: true });
  const name = join(out, `bots-demo-${theme}`);
  const raw = `${name}.raw.webm`;
  await video.saveAs(raw);
  const ffmpeg = (...args: string[]) =>
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-ss",
      lead.toFixed(2),
      "-i",
      raw,
      ...args,
    ]);
  try {
    ffmpeg(
      "-c:v",
      "libvpx-vp9",
      "-b:v",
      "0",
      "-crf",
      "30",
      "-deadline",
      "good",
      "-cpu-used",
      "4",
      "-row-mt",
      "1",
      `${name}.webm`,
    );
    ffmpeg(
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "20",
      "-movflags",
      "+faststart",
      `${name}.mp4`,
    );
    rmSync(raw);
  } catch (error) {
    // Without ffmpeg the take is kept whole, blank start and all, and there is no .mp4.
    console.warn("ffmpeg is not installed or failed; keeping the untrimmed .webm.", error);
    renameSync(raw, `${name}.webm`);
  }
}

/** Lets a step the demo daemon holds go on (see its gates). */
async function release(name: string) {
  const response = await fetch(`${DAEMON}/demo/release`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  expect(response.ok).toBe(true);
}

/** Moves, clicks and types as a person would, so the video can be followed. */
class Demo {
  private readonly page: Page;
  private readonly theme: string;
  constructor(page: Page, theme: string) {
    this.page = page;
    this.theme = theme;
  }
  /** Glides the cursor to the middle of a control, then clicks it. */
  async click(target: Locator, button: "left" | "right" = "left") {
    await target.waitFor({ state: "visible", timeout: 30_000 });
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error("Nothing to click");
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 24 });
    await this.page.waitForTimeout(220);
    await target.click({ button });
    await this.page.waitForTimeout(250);
  }
  /** Types at a readable speed, the cursor moved off the field so the words stay in view. */
  async type(field: Locator, text: string, delay = 60) {
    const box = await field.boundingBox();
    if (box)
      await this.page.mouse.move(box.x + box.width - 60, box.y + box.height + 70, { steps: 12 });
    await field.pressSequentially(text, { delay });
  }
  /** The pause after a step; with DEMO_SHOTS, its screenshot. */
  async beat(name: string, ms = BEAT) {
    if (shots) await this.page.screenshot({ path: join(shots, `${this.theme}-${name}.png`) });
    await this.page.waitForTimeout(ms);
  }
}

/**
 * A plain visible cursor for the recording (a headless browser draws none), with a ring on each
 * click. Test-only: it is injected into the page by this script, never part of the app.
 */
function cursorOverlay() {
  if (window !== window.top) return;
  const install = () => {
    const cursor = document.createElement("div");
    cursor.setAttribute("aria-hidden", "true");
    cursor.innerHTML =
      '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 13.8 L10.6 20.4 L13.4 19.2 L10.4 12.8 L16.5 12.6 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    Object.assign(cursor.style, {
      position: "fixed",
      left: "0",
      top: "0",
      zIndex: "2147483647",
      pointerEvents: "none",
      transform: "translate(-100px, -100px)",
      filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))",
    });
    const ring = document.createElement("div");
    ring.setAttribute("aria-hidden", "true");
    Object.assign(ring.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: "28px",
      height: "28px",
      marginLeft: "-14px",
      marginTop: "-14px",
      borderRadius: "50%",
      border: "2px solid rgba(120,160,255,.9)",
      zIndex: "2147483646",
      pointerEvents: "none",
      opacity: "0",
    });
    document.documentElement.append(ring, cursor);
    document.addEventListener(
      "mousemove",
      (event) => {
        cursor.style.transform = `translate(${event.clientX - 3}px, ${event.clientY - 2}px)`;
      },
      true,
    );
    document.addEventListener(
      "mousedown",
      (event) => {
        ring.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
        ring.animate(
          [
            { opacity: 1, scale: "0.5" },
            { opacity: 0, scale: "1.4" },
          ],
          { duration: 450, easing: "ease-out" },
        );
      },
      true,
    );
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  else install();
}
