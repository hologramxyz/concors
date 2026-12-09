import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { signedIn } from "../signed-in.ts";

/**
 * EXPLORATION ONLY (explore/design-language, never merged). One take per design and theme: the
 * key screens as screenshots, then the same short walkthrough recorded as video in a second
 * window, then the screens that come after it. Every design sees the same story from `daemon.ts`,
 * the same window size and the same steps, so the pictures and videos compare like for like.
 * See `playwright.config.ts` beside it for how to run it.
 */
const design = (process.env["DESIGN"] ?? "off") as "off" | "a" | "b" | "c";
const folder = design === "off" ? "baseline" : design;
const shotsDir = join(import.meta.dirname, "../../screens/design-language", folder);
const videosDir = join(import.meta.dirname, "../../../design-language-videos");
const DAEMON = "http://127.0.0.1:7459";
const START = `/?design=${design}`;
const checksDir = join(import.meta.dirname, "../../test-results/design-language-checks");

test("design language capture", async ({ page, browser }, info) => {
  test.setTimeout(15 * 60_000);
  const theme = info.project.name === "light" ? "light" : "dark";
  mkdirSync(shotsDir, { recursive: true });
  const daemon = await startDaemon();
  try {
    await capture(page, browser, theme);
  } finally {
    await daemon();
  }
});

async function startDaemon() {
  const child = spawn(process.execPath, [join(import.meta.dirname, "daemon.ts")], {
    env: { ...process.env, CONCORS_E2E_UI_ORIGIN: "http://localhost:1459" },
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

async function release(name: string) {
  await fetch(`${DAEMON}/demo/release`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

/** Launch notices the captures have no part for, and the sound a headless browser cannot play. */
async function prepare(page: Page) {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
    localStorage.setItem(
      "concors.notifications.v2",
      JSON.stringify({ sound: false, desktop: false }),
    );
  });
  await signedIn(page, "Dekid", undefined, { supervisorLanding: true });
}

function ui(page: Page) {
  const supervisor = page.getByTestId("supervisor-page");
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  return {
    supervisor,
    sidebar,
    bots: sidebar.getByRole("region", { name: "Bots" }),
    log: supervisor.getByRole("log", { name: "Chat timeline" }),
    composer: supervisor.getByRole("textbox", { name: /^Message / }),
    views: page.getByRole("tablist", { name: "Supervisor view" }),
    column: (name: string) => page.locator(`[data-board-column="${name}"]`),
    needsYou: page.locator("[data-bot-header] [data-bot-needs-you]"),
    review: page.getByRole("dialog", { name: "Review Needs you item" }),
    row: (name: string) => sidebar.locator("[data-agent-id]", { hasText: name }),
  };
}

async function capture(page: Page, browser: Browser, theme: "light" | "dark") {
  const failures: string[] = [];
  const contrast: Record<string, ContrastMiss[]> = {};
  /** A screenshot once things settle; a step that fails is noted and the take goes on. */
  const shot = async (name: string, step?: () => Promise<unknown>) => {
    try {
      if (step) await step();
      await page.waitForTimeout(700);
      await page.screenshot({ path: join(shotsDir, `${name}-${theme}.png`) });
      contrast[name] = await page.evaluate(contrastProbe);
    } catch (error) {
      failures.push(`${name}: ${String(error).split("\n")[0]}`);
      await page.keyboard.press("Escape").catch(() => undefined);
    }
  };
  const $ = ui(page);
  await prepare(page);
  await page.goto(START);
  await expect($.supervisor.getByText(/^Hi, I'm your Supervisor/)).toBeVisible({
    timeout: 30_000,
  });
  await page.mouse.move(1430, 890);

  // h. First run: the Supervisor alone, with its welcome.
  await shot("h1-first-run");

  // The team, each from the "+" with its name. The first dialog is captured filled in.
  for (const name of ["Builder", "Checker", "Scribe"]) {
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New bot" });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    if (name === "Builder") await shot("d2-dialog-new-bot");
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name })).toBeAttached();
  }

  // The workspace, opened from its folder; it starts an empty chat, the other empty state.
  await page.getByRole("button", { name: "Open workspace menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
  const folders = page.getByRole("dialog", { name: "Open folder" });
  await folders.getByText("agent-sandbox-demo", { exact: true }).click();
  await folders.getByRole("button", { name: "Open folder", exact: true }).click();
  await expect(folders).toHaveCount(0);
  await page.mouse.move(1430, 890);
  await shot("h2-empty-chat");
  // Closing the empty chat; the story's chats come from the bots.
  await page
    .getByRole("button", { name: /^Close/ })
    .last()
    .click();

  // The day's work, typed to the Supervisor; all three bots end up waiting on the person.
  await $.bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  await $.composer.click();
  await $.composer.fill(
    "We're shipping a small update to agent-sandbox-demo today. Split it across the team and don't do the work yourself. Ask Builder to fix the total bug in cart.js, ask Scribe to write a README but to ask me first whether I want it short or detailed, and ask Checker to make sure the tests run on this machine.",
  );
  await release("scribe-ask");
  await $.supervisor.getByRole("button", { name: "Send message", exact: true }).click();
  await expect($.log).toContainText("I handed the work to the team", { timeout: 30_000 });
  await expect($.needsYou).toHaveAccessibleName(/^3 /, { timeout: 45_000 });
  await page.mouse.move(1430, 890);

  // c. The sidebar with the team at work, and the Supervisor's chat.
  await shot("c1-sidebar-supervisor");

  // a. A workspace chat mid-turn: reads, a command waiting, the activity row.
  await shot("a1-chat-running", async () => {
    await $.row("Fix cart total").click();
    await expect(page.getByText("node --test").first()).toBeVisible();
    await page.mouse.move(1430, 890);
  });

  // b. The composer with its model picker open, then its thinking menu.
  const chatComposer = page.getByRole("textbox", { name: /^Message / }).last();
  await shot("b1-model-picker", async () => {
    await chatComposer.click();
    await chatComposer.fill("Also add a test for an empty qty");
    await page.getByRole("button", { name: "Agent and model", exact: true }).last().click();
    await expect(page.getByRole("dialog").or(page.getByRole("menu")).first()).toBeVisible();
  });
  await page.keyboard.press("Escape");
  await shot("b2-composer-menu", async () => {
    await page.getByRole("button", { name: "Thinking effort", exact: true }).last().click();
    await expect(page.getByRole("menu").or(page.getByRole("listbox")).first()).toBeVisible();
  });
  await page.keyboard.press("Escape");
  await chatComposer.fill("");

  // c. Switching chats: the other bot chat.
  await shot("c2-switched-chat", async () => {
    await $.row("Write README").click();
    await page.mouse.move(1430, 890);
  });

  // e. Search.
  await shot("e1-search", async () => {
    await $.sidebar.getByRole("button", { name: "Search", exact: true }).click();
    await page.keyboard.type("cart");
  });
  await page.keyboard.press("Escape");

  // d. A menu: a bot's row menu.
  await $.bots.getByRole("button", { name: "Supervisor", exact: true }).click();
  await shot("d3-menu", async () => {
    const scribe = $.bots.getByRole("button", { name: "Scribe", exact: true });
    const id = await scribe.getAttribute("data-bot-id");
    await page.locator(`[data-bot-row="${id}"]`).click({ button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
  });
  await page.keyboard.press("Escape");

  // g. The Kanban, with every bot's card where it stands.
  await shot("g1-kanban", async () => {
    await $.views.getByRole("tab", { name: /^Kanban/ }).click();
    await expect($.column("Needs you").locator("[data-board-card]").first()).toBeVisible();
    await page.mouse.move(1430, 890);
  });
  await $.views.getByRole("tab", { name: /^Chat/ }).click();

  // f. The Needs you review: 1 of 3, then the question with an option picked.
  await shot("f1-needs-you-1-of-3", async () => {
    await $.needsYou.click();
    await expect($.review).toContainText("1 of 3");
    await page.mouse.move(1430, 890);
  });
  await shot("f2-needs-you-option", async () => {
    for (let step = 0; step < 3; step++) {
      if (await $.review.getByRole("radio").count()) break;
      await $.review.getByRole("button", { name: "Next item" }).click();
    }
    await $.review.getByRole("radio", { name: /Short/ }).click();
    await $.review.getByRole("button", { name: "Submit answer" }).hover();
  });
  await page.keyboard.press("Escape");
  await expect($.review).toHaveCount(0);

  // d. Settings.
  await shot("d1-settings", async () => {
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: /Settings/ }).click();
    await page.getByText("Appearance", { exact: true }).first().click();
    await page.mouse.move(1430, 890);
  });
  await page.keyboard.press("Escape");
  await page.goto(START);
  await expect($.supervisor).toBeVisible({ timeout: 30_000 });

  // The walkthrough, recorded in a window of its own so the video starts with it.
  await walkthrough(browser, theme).catch((error: unknown) =>
    failures.push(`walkthrough: ${String(error).split("\n")[0]}`),
  );

  // After the walkthrough: the answer went in. Everything else is allowed so the chats finish.
  await page.reload();
  await expect($.supervisor).toBeVisible({ timeout: 30_000 });
  await page.mouse.move(1430, 890);
  await shot("f3-answer-submitted");
  // Every remaining approval allowed from its Kanban card, until nothing is in progress.
  await $.views.getByRole("tab", { name: /^Kanban/ }).click();
  const allow = $.column("Needs you").getByRole("button", { name: "Allow once", exact: true });
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (await allow.count()) {
      await allow.first().click();
      await page.waitForTimeout(1200);
      continue;
    }
    const busy = await $.column("In progress").locator("[data-board-card]").count();
    const waiting = await $.column("Needs you").locator("[data-board-card]").count();
    if (!busy && !waiting) break;
    await page.waitForTimeout(800);
  }
  await $.views.getByRole("tab", { name: /^Chat/ }).click();
  await shot("g2-kanban-done", async () => {
    await $.views.getByRole("tab", { name: /^Kanban/ }).click();
    await expect($.column("Done").locator("[data-board-card]").first()).toBeVisible({
      timeout: 30_000,
    });
    await page.mouse.move(1430, 890);
  });
  await $.views.getByRole("tab", { name: /^Chat/ }).click();
  await shot("a2-chat-finished", async () => {
    await $.row("Fix cart total").click();
    await expect(page.getByText("All 3 tests pass").first()).toBeVisible({ timeout: 30_000 });
    await page.mouse.move(1430, 890);
  });

  // d. A toast: a chat deleted, with Undo.
  await shot("d4-toast", async () => {
    await $.sidebar.getByRole("button", { name: "Actions for Write README" }).click();
    await page.getByRole("menuitem", { name: /Delete/ }).click();
    const confirm = page.getByRole("button", { name: /^Delete/ }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(page.getByRole("status").filter({ hasText: "Undo" })).toBeVisible();
  });

  // Reduced motion: every motion token of the direction collapses (checked on a dialog and on a
  // timeline row, whose animations should then take no time).
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "New bot", exact: true }).click();
  await expect(page.locator('[data-slot="dialog-content"]').first()).toBeVisible();
  const reduced = await page.evaluate(() => {
    const read = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const style = getComputedStyle(element);
      return {
        animationDuration: style.animationDuration,
        transitionDuration: style.transitionDuration,
      };
    };
    const root = getComputedStyle(document.documentElement);
    return {
      dialog: read('[data-slot="dialog-content"]'),
      row: read("[data-message-id]"),
      button: read('[data-slot="button"]'),
      tokens: ["--dl-dur-enter", "--dl-dur-list", "--dl-dur-done", "--dl-dur-hover"].map(
        (name) => `${name}: ${root.getPropertyValue(name).trim() || "(unset)"}`,
      ),
    };
  });
  await page.keyboard.press("Escape");
  mkdirSync(checksDir, { recursive: true });
  writeFileSync(
    join(checksDir, `${folder}-${theme}.json`),
    JSON.stringify({ failures, reduced, contrast }, null, 2),
  );

  if (failures.length)
    console.warn(`[${design} ${theme}] steps that failed:\n` + failures.join("\n"));
}

/**
 * The same short walkthrough for every design: open and close a dialog, open a menu, switch chats,
 * switch to the Kanban and back, send a message and let its turn finish, answer a Needs you card.
 */
async function walkthrough(browser: Browser, theme: "light" | "dark") {
  mkdirSync(videosDir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: theme,
    recordVideo: { dir: videosDir, size: { width: 1440, height: 900 } },
  });
  const page = await context.newPage();
  await page.addInitScript(cursorOverlay);
  await prepare(page);
  await page.goto(START);
  const $ = ui(page);
  await expect($.supervisor).toBeVisible({ timeout: 30_000 });
  await expect($.needsYou).toBeVisible({ timeout: 30_000 });
  const human = new Human(page);
  await page.mouse.move(820, 620);
  await page.waitForTimeout(800);

  // A dialog, opened and closed.
  await human.click(page.getByRole("button", { name: "New bot", exact: true }));
  await page.waitForTimeout(900);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(700);
  // A menu, opened and closed.
  const scribe = $.bots.getByRole("button", { name: "Scribe", exact: true });
  const id = await scribe.getAttribute("data-bot-id");
  await human.click(page.locator(`[data-bot-row="${id}"]`), "right");
  await page.waitForTimeout(900);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  // Switching chats.
  await human.click($.row("Fix cart total"));
  await page.waitForTimeout(900);
  await human.click($.row("Write README"));
  await page.waitForTimeout(900);
  await human.click($.bots.getByRole("button", { name: "Supervisor", exact: true }));
  await page.waitForTimeout(900);
  // Chat to Kanban and back.
  await human.click($.views.getByRole("tab", { name: /^Kanban/ }));
  await page.waitForTimeout(1500);
  await human.click($.views.getByRole("tab", { name: /^Chat/ }));
  await page.waitForTimeout(900);
  // A message, streamed back until its turn finishes.
  await human.click($.composer);
  await $.composer.pressSequentially("What is everyone doing?", { delay: 40 });
  await human.click($.supervisor.getByRole("button", { name: "Send message", exact: true }));
  await expect($.log).toContainText("is waiting on you: should the README", { timeout: 30_000 });
  await page.waitForTimeout(1800);
  // The Needs you card: step to Scribe's question, pick Short, submit.
  await human.click($.needsYou);
  await page.waitForTimeout(900);
  for (let step = 0; step < 3; step++) {
    if (await $.review.getByRole("radio").count()) break;
    await human.click($.review.getByRole("button", { name: "Next item" }));
    await page.waitForTimeout(600);
  }
  await human.click($.review.getByRole("radio", { name: /Short/ }));
  await human.click($.review.getByRole("button", { name: "Submit answer" }));
  await page.waitForTimeout(2500);
  const video = page.video();
  await context.close();
  const target = join(videosDir, `${folder}-${theme}.webm`);
  await video?.saveAs(target);
  await video?.delete();
}

/** Moves and clicks as a person would, so the video can be followed. */
class Human {
  constructor(private readonly page: Page) {}
  async click(target: Locator, button: "left" | "right" = "left") {
    await target.waitFor({ state: "visible", timeout: 30_000 });
    const box = await target.boundingBox();
    if (!box) throw new Error("Nothing to click");
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
    await this.page.waitForTimeout(160);
    await target.click({ button });
    await this.page.waitForTimeout(200);
  }
}

/** A plain visible cursor for the recording (a headless browser draws none). Test-only. */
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
    });
    document.documentElement.append(cursor);
    document.addEventListener(
      "mousemove",
      (event) => {
        cursor.style.transform = `translate(${event.clientX - 3}px, ${event.clientY - 2}px)`;
      },
      true,
    );
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  else install();
}

interface ContrastMiss {
  text: string;
  ratio: number;
  needs: number;
  color: string;
  background: string;
}

/**
 * Text on screen below WCAG AA contrast: 4.5:1, or 3:1 for large text. The background is found by
 * walking up to the first opaque fill, blending any translucent fills on the way. Approximate: it
 * cannot see images, gradients or shadows, so it is a screen to compare between designs, not a
 * verdict. Runs in the page.
 */
function contrastProbe(): ContrastMiss[] {
  // One shared 1×1 canvas, sized once: resizing a canvas resets its fill.
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const probe = canvas.getContext("2d", { willReadFrequently: true });
  const parse = (value: string): [number, number, number, number] | null => {
    if (!probe || !value) return null;
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = "rgb(0 0 0 / 0)";
    probe.fillStyle = value;
    probe.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = probe.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const at = (list: number[], i: number) => list[i] ?? 0;
  const over = (top: number[], under: number[]) =>
    [0, 1, 2].map((i) => at(top, i) * at(top, 3) + at(under, i) * (1 - at(top, 3))).concat(1);
  const luminance = (rgb: number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.slice(0, 3).map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const backgroundOf = (element: Element | null): number[] => {
    const layers: number[][] = [];
    for (let node = element; node; node = node.parentElement) {
      const fill = parse(getComputedStyle(node).backgroundColor);
      if (fill && fill[3] > 0) {
        layers.push(fill);
        if (fill[3] >= 1) break;
      }
    }
    let result = parse(getComputedStyle(document.body).backgroundColor) ?? [255, 255, 255, 1];
    if (result[3] < 1) result = [255, 255, 255, 1];
    for (const layer of layers.reverse()) result = over(layer, result) as typeof result;
    return result;
  };
  const misses: ContrastMiss[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set<Element>();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!element || seen.has(element) || !node.textContent?.trim()) continue;
    seen.add(element);
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || style.visibility === "hidden") continue;
    if (box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
    // Disabled controls and placeholder-like hints are exempt in WCAG; skip what is inert.
    if (element.closest("[disabled], [aria-disabled='true'], [inert], [aria-hidden='true']"))
      continue;
    let opacity = 1;
    for (let up: Element | null = element; up; up = up.parentElement)
      opacity *= Number(getComputedStyle(up).opacity);
    if (opacity < 0.95) continue; // mid-animation or deliberately faded; not a resting state
    const background = backgroundOf(element);
    const color = parse(style.color);
    if (!color) continue;
    const ink = over(color, background);
    const [hi = 0, lo = 0] = [luminance(ink), luminance(background)].sort((x, y) => y - x);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(style.fontSize);
    const bold = Number(style.fontWeight) >= 700;
    const needs = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
    if (ratio + 0.01 < needs)
      misses.push({
        text: node.textContent.trim().slice(0, 40),
        ratio: Math.round(ratio * 100) / 100,
        needs,
        color: style.color,
        background: `rgb(${background.slice(0, 3).map(Math.round).join(" ")})`,
      });
  }
  return misses;
}
