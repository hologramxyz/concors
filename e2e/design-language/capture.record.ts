import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect, type Browser, type Locator, type Page } from "@playwright/test";
import { signedIn } from "../signed-in.ts";
import { SCENE_HOME, holdSupervisorTurn, seedScene } from "./scene.ts";

/**
 * EXPLORATION ONLY (explore/design-language-v2, -bold, -v3, -v4 and -v5, never merged). One take per look and theme: the
 * key screens as screenshots, the new screens first (Overview, the Needs you dialog, the Supervisor
 * page, Customize, the sidebar, the activity row and a split), then the same short walkthrough
 * recorded as video in a second window, then the screens that come after it. Every take starts a
 * fresh daemon (`daemon.ts`) and seeds the same scene (`scene.ts`), at the same window size, so the
 * pictures and videos compare like for like. See `playwright.config.ts` beside it for how to run it.
 */
const design = (process.env["DESIGN"] ?? "off") as "off" | "soft";
/** PALETTE=signal | mono | cobalt: the brand palette on Soft (Signal by default). */
const palette = process.env["PALETTE"] ?? "signal";
const folder = design === "off" ? "baseline" : `${design}-${palette}`;
const shotsDir = join(import.meta.dirname, "../../screens/design-language-v5", folder);
const videosDir = join(import.meta.dirname, "../../../design-language-videos/v5");
/** DL_ONLY=n2,n3 takes only those screens, and no walkthrough: for trying a look while building it. */
const only = process.env["DL_ONLY"]?.split(",").map((name) => name.trim());
const DAEMON = "http://127.0.0.1:7459";
const WS = "ws://127.0.0.1:7459/ws";
const DATA = "/tmp/concors-design-language-v2/daemon";
const START = design === "off" ? "/?design=off" : `/?design=${design}&palette=${palette}`;
const checksDir = join(import.meta.dirname, "../../test-results/design-language-v5-checks");

test("design language capture", async ({ page, browser }, info) => {
  test.setTimeout(15 * 60_000);
  const theme = info.project.name === "light" ? "light" : "dark";
  mkdirSync(shotsDir, { recursive: true });
  const daemon = await startDaemon();
  try {
    const { supervisor } = await seedScene(WS);
    await capture(page, browser, theme, supervisor);
  } finally {
    await daemon();
  }
});

async function startDaemon() {
  rmSync(DATA, { recursive: true, force: true });
  // A fake home folder: the folder picker and every path on screen show it, never the real one.
  rmSync(SCENE_HOME, { recursive: true, force: true });
  for (const folder of ["Desktop", "Documents", "Downloads", "projects"])
    mkdirSync(join(SCENE_HOME, folder), { recursive: true });
  const child = spawn(process.execPath, [join(import.meta.dirname, "daemon.ts")], {
    env: {
      ...process.env,
      CONCORS_DATA_DIR: DATA,
      HOME: SCENE_HOME,
      CONCORS_E2E_UI_ORIGIN: "http://localhost:1459",
    },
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

/**
 * Launch notices the captures have no part for, the sound a headless browser cannot play, and
 * Overview with the Supervisor's quick chat closed, as the Overview specs open it.
 */
async function prepare(page: Page) {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    localStorage.setItem("concors.mobile-app-ios.dismissed", "true");
    localStorage.setItem(
      "concors.notifications.v2",
      JSON.stringify({ sound: false, desktop: false }),
    );
    if (!sessionStorage.getItem("design-language")) {
      sessionStorage.setItem("design-language", "1");
      localStorage.setItem("concors.supervisor-open", "closed");
      localStorage.setItem("concors.overview-view", "list");
    }
  });
  await signedIn(page, "Dekid", undefined, { supervisorLanding: true });
}

function ui(page: Page) {
  const sidebar = page.getByRole("navigation", { name: "Primary" });
  const main = page.locator("[data-supervisor-main]");
  return {
    sidebar,
    main,
    overview: sidebar.locator("[data-overview-nav]"),
    supervisorRow: sidebar.locator("[data-supervisor-nav] > button").first(),
    list: page.locator("[data-overview-list]"),
    board: page.locator("[data-board]"),
    views: page.getByRole("tablist", { name: "Overview view" }),
    column: (name: string) => page.locator(`[data-board-column="${name}"]`),
    review: page.getByRole("dialog", { name: "Review Needs you item" }),
    customize: page.getByRole("dialog", { name: "Customize Supervisor" }),
    log: main.getByRole("log", { name: "Chat timeline" }),
    row: (name: string) =>
      sidebar.locator("[data-sidebar-row] button[data-agent-id]", { hasText: name }).first(),
    reviewRow: (name: string) =>
      page.getByRole("button", { name: `Review ${name}`, exact: true }).first(),
  };
}

async function openOverview(page: Page, view: "List" | "Board") {
  const $ = ui(page);
  await $.overview.click();
  await $.views.getByRole("tab", { name: view }).click();
  await expect(view === "List" ? $.list : $.board).toBeVisible();
}

async function capture(page: Page, browser: Browser, theme: "light" | "dark", supervisor: string) {
  const failures: string[] = [];
  const contrast: Record<string, ContrastMiss[]> = {};
  const bans: Record<string, Record<string, string[]>> = {};
  /** A screenshot once things settle; a step that fails is noted and the take goes on. */
  const shot = async (name: string, step?: () => Promise<unknown>) => {
    if (only && !only.some((prefix) => name.startsWith(`${prefix}-`))) return;
    try {
      if (step) await step();
      await page.waitForTimeout(700);
      await page.screenshot({ path: join(shotsDir, `${name}-${theme}.png`) });
      contrast[name] = await page.evaluate(contrastProbe);
      bans[name] = await page.evaluate(banProbe);
    } catch (error) {
      failures.push(`${name}: ${String(error).split("\n")[0]}`);
      await page.keyboard.press("Escape").catch(() => undefined);
    }
  };
  const away = () => page.mouse.move(1430, 890);
  const home = async () => {
    await page.goto(START);
    await expect($.overview).toBeVisible({ timeout: 30_000 });
  };
  const $ = ui(page);
  await prepare(page);
  await home();

  // a. Overview: the List, then the Board.
  await shot("n1-overview-list", async () => {
    await openOverview(page, "List");
    await expect($.list).toContainText("Level select", { timeout: 30_000 });
    await away();
  });
  await shot("n2-overview-board", async () => {
    await openOverview(page, "Board");
    await expect($.column("Needs you").locator("[data-board-card]")).toHaveCount(3, {
      timeout: 30_000,
    });
    await away();
  });

  // b. The Needs you dialog: a question with an option picked, a permission, a plan.
  await shot("n3-needs-you-question", async () => {
    // Over the Board, the same for every palette and whichever screens were taken before.
    await openOverview(page, "Board");
    await $.reviewRow("Level select").click({ position: { x: 8, y: 6 } });
    await expect($.review.getByRole("radio").first()).toBeVisible();
    await $.review.getByRole("radio").first().click();
    await $.review.getByRole("button", { name: "Confirm" }).hover();
  });
  await page.keyboard.press("Escape");
  await expect($.review).toHaveCount(0);
  await shot("n4-needs-you-permission", async () => {
    // Over the Board, the same for every palette and whichever screens were taken before.
    await openOverview(page, "Board");
    await $.reviewRow("Game QA").click({ position: { x: 8, y: 6 } });
    await expect($.review.getByRole("button", { name: "Allow once" })).toBeVisible();
    await $.review.getByRole("button", { name: "Allow once" }).hover();
  });
  await page.keyboard.press("Escape");
  await expect($.review).toHaveCount(0);
  await shot("n5-needs-you-plan", async () => {
    // Over the Board, the same for every palette and whichever screens were taken before.
    await openOverview(page, "Board");
    await $.reviewRow("Save system").click({ position: { x: 8, y: 6 } });
    await expect($.review).toBeVisible();
    await away();
  });
  await page.keyboard.press("Escape");
  await expect($.review).toHaveCount(0);

  // f. Workspace / chat with the Ask link: a List row, hovered.
  await shot("n7-workspace-ask", async () => {
    await openOverview(page, "List");
    const row = $.list.locator("li[data-overview-card]", { hasText: "Changelog" }).first();
    await row.hover();
    await expect(row.getByRole("button", { name: "Ask Supervisor" })).toBeVisible();
  });

  // e. The sidebar: the Supervisor row with its count, the Overview row, the workspaces' rows.
  await shot("n6-sidebar", async () => {
    await expect(page.locator("[data-supervisor-nav] [data-needs-you-count]")).toBeVisible();
    await $.row("HUD polish").hover();
  });

  // c. The Supervisor page: its character and the fade under the header.
  await shot("c1-sidebar-supervisor", async () => {
    await $.supervisorRow.click();
    await expect($.main).toBeVisible();
    await expect($.log).toContainText("I started Changelog", { timeout: 30_000 });
    await away();
  });

  // d. Customize Supervisor: a new look and name, not saved.
  await shot("n8-customize", async () => {
    await $.main.getByRole("button", { name: "Customize Supervisor" }).click();
    await expect($.customize).toBeVisible();
    await $.customize.getByRole("textbox", { name: "Name" }).fill("Scout");
    const color = $.customize.getByRole("radiogroup", { name: "Color" }).getByRole("radio");
    await color.nth(4).check({ force: true });
    await $.customize.getByRole("button", { name: "Save", exact: true }).hover();
  });
  await page.keyboard.press("Escape");
  await expect($.customize).toHaveCount(0);

  // d. A dialog of the shared kind: opening a folder as a workspace.
  await shot("d2-dialog", async () => {
    await page.getByRole("button", { name: "Open workspace menu" }).first().click();
    await page.getByRole("menuitem", { name: "Open folder", exact: true }).click();
    await expect(page.locator('[data-slot="dialog-content"]').first()).toBeVisible();
    await away();
  });
  await page.keyboard.press("Escape");

  // a. A workspace chat mid-turn: a command waiting, its activity row.
  await shot("a1-chat-running", async () => {
    await $.row("Game QA").click();
    await expect(page.getByRole("button", { name: "Allow once" }).first()).toBeVisible();
    await away();
  });

  // b. The composer with its model picker open, then its thinking menu.
  const chatComposer = page.getByRole("textbox", { name: /^Message / }).last();
  await shot("b1-model-picker", async () => {
    await chatComposer.click();
    await chatComposer.fill("Also run the level tests");
    await page.getByRole("button", { name: "Agent and model", exact: true }).last().click();
    await expect(page.getByRole("dialog").or(page.getByRole("menu")).first()).toBeVisible();
  });
  await page.keyboard.press("Escape");
  await shot("b2-composer-menu", async () => {
    await page.getByRole("button", { name: "Thinking effort", exact: true }).last().click();
    await expect(page.getByRole("menu").or(page.getByRole("listbox")).first()).toBeVisible();
  });
  await page.keyboard.press("Escape");
  await chatComposer.fill("").catch(() => undefined);

  // g. The activity row while a turn runs, then a split pane being resized.
  await shot("n9-activity-row", async () => {
    await $.row("HUD polish").click();
    await expect(page.getByText("Hello from").first()).toBeVisible({ timeout: 15_000 });
    await away();
  });
  await shot("n10-split-resize", async () => {
    await page.getByRole("button", { name: "Pane actions", exact: true }).first().click();
    await page.getByRole("menuitem", { name: "Split horizontally", exact: true }).click();
    const handle = page.getByRole("separator", { name: "Resize split" }).first();
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    if (!box) throw new Error("No split handle");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 140, box.y + box.height / 2, { steps: 8 });
    await expect(page.locator("html[data-pane-resizing]")).toHaveCount(1);
  });
  await page.mouse.up();
  await home();

  // c. Switching chats: the finished one.
  await shot("c2-switched-chat", async () => {
    await $.row("Release editor").click();
    await away();
  });

  // e. Search.
  await shot("e1-search", async () => {
    await $.sidebar.getByRole("button", { name: "Search", exact: true }).click();
    await page.keyboard.type("level");
  });
  await page.keyboard.press("Escape");

  // d. A menu: a chat's row menu.
  await shot("d3-menu", async () => {
    await $.row("Changelog").hover();
    await $.sidebar.getByRole("button", { name: "Actions for Changelog" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
  });
  await page.keyboard.press("Escape");

  // d. Settings.
  await shot("d1-settings", async () => {
    await page.getByRole("button", { name: /^Account:/ }).click();
    await page.getByRole("menuitem", { name: /Settings/ }).click();
    await page.getByText("Appearance", { exact: true }).first().click();
    await away();
  });
  await page.keyboard.press("Escape");
  await home();

  // The walkthrough, recorded in a window of its own so the video starts with it.
  if (!only)
    await walkthrough(browser, theme).catch((error: unknown) =>
      failures.push(`walkthrough: ${String(error).split("\n").slice(0, 4).join(" ")}`),
    );

  // c. The Supervisor page with a turn running.
  await holdSupervisorTurn(WS, supervisor).catch((error: unknown) =>
    failures.push(`supervisor turn: ${String(error).split("\n")[0]}`),
  );
  await home();
  await shot("n11-supervisor-running", async () => {
    await $.supervisorRow.click();
    await expect(page.locator("[data-turn-status]").first()).toBeVisible({ timeout: 15_000 });
    await away();
  });

  // a. A finished chat: Game QA's command allowed from its Overview row, its turn done.
  await shot("a2-chat-finished", async () => {
    await openOverview(page, "List");
    const row = $.list.locator("li[data-overview-card]", { hasText: "Game QA" }).first();
    await row.getByRole("button", { name: "Allow once" }).click();
    await $.row("Game QA").click();
    await expect(page.getByText("All checks passed").first()).toBeVisible({ timeout: 30_000 });
    await away();
  });

  // h. An empty chat: a new tab in the workspace.
  await shot("h2-empty-chat", async () => {
    await page.getByRole("button", { name: "New tab", exact: true }).first().click();
    await expect(page.getByRole("textbox", { name: /^Message / }).last()).toBeVisible();
    await away();
  });

  // d. A toast: a chat deleted, with Undo.
  await shot("d4-toast", async () => {
    await $.row("Changelog").hover();
    await $.sidebar.getByRole("button", { name: "Actions for Changelog" }).click();
    await page.getByRole("menuitem", { name: /Delete/ }).click();
    const confirm = page.getByRole("button", { name: /^Delete/ }).last();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(page.getByRole("status").filter({ hasText: "Undo" })).toBeVisible();
  });

  // Reduced motion: every motion token of the direction collapses (checked on a dialog, a timeline
  // row and a button, whose animations and transitions should then take no time).
  await page.emulateMedia({ reducedMotion: "reduce" });
  await home();
  await $.supervisorRow.click();
  await $.main.getByRole("button", { name: "Customize Supervisor" }).click();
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
  await page.emulateMedia({ reducedMotion: null });

  // Reduced transparency: every glass surface is solid and nothing is blurred (the sidebar, a menu
  // and the Needs you popup). Playwright has no switch for it; Chromium's own emulation does.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
  });
  await home();
  await openOverview(page, "Board");
  // Level select was answered in the walkthrough; Save system's plan still waits.
  await $.reviewRow("Save system").click({ position: { x: 8, y: 6 } });
  await expect($.review).toBeVisible();
  const solid = await page.evaluate(() => {
    const read = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, backdropFilter: style.backdropFilter };
    };
    return {
      matches: matchMedia("(prefers-reduced-transparency: reduce)").matches,
      sidebar: read("#app-sidebar"),
      popup: read("[data-needs-you-popup]"),
      reply: read("[data-needs-you-reply] > div"),
    };
  });
  await page.keyboard.press("Escape");
  await cdp.send("Emulation.setEmulatedMedia", { features: [] });

  mkdirSync(checksDir, { recursive: true });
  writeFileSync(
    join(checksDir, `${folder}-${theme}${only ? "-quick" : ""}.json`),
    JSON.stringify({ failures, reduced, solid, bans, contrast }, null, 2),
  );

  if (failures.length)
    console.warn(`[${design} ${theme}] steps that failed:\n` + failures.join("\n"));
}

/**
 * The same short walkthrough for every design: open Overview, open the Needs you dialog and answer
 * the question, open the Supervisor page and Customize, switch chats, and let a turn finish.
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
  await expect($.overview).toBeVisible({ timeout: 30_000 });
  const human = new Human(page);
  await page.mouse.move(820, 620);
  await page.waitForTimeout(800);

  // Overview: the List, then the Board.
  await human.click($.overview);
  await page.waitForTimeout(900);
  await human.click($.views.getByRole("tab", { name: "Board" }));
  await page.waitForTimeout(1200);
  // The Needs you dialog: the question, its first option, confirmed.
  await human.click($.reviewRow("Level select"));
  await page.waitForTimeout(900);
  await human.click($.review.getByRole("radio").first());
  await human.click($.review.getByRole("button", { name: "Confirm" }));
  await page.waitForTimeout(1500);
  if (await $.review.count()) await page.keyboard.press("Escape");
  await page.waitForTimeout(600);
  // The Supervisor page, and Customize opened, a body tried, and closed.
  await human.click($.supervisorRow);
  await page.waitForTimeout(1200);
  await human.click($.main.getByRole("button", { name: "Customize Supervisor" }));
  await page.waitForTimeout(900);
  await human.click($.customize.getByRole("radiogroup", { name: "Body" }).locator("label").nth(2));
  await page.waitForTimeout(700);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(700);
  // Switching chats.
  await human.click($.row("HUD polish"));
  await page.waitForTimeout(900);
  await human.click($.row("Release editor"));
  await page.waitForTimeout(900);
  // A message, streamed back until its turn finishes.
  const composer = page.getByRole("textbox", { name: /^Message / }).last();
  await human.click(composer);
  await composer.pressSequentially("Write a haiku about the level", { delay: 40 });
  await page.keyboard.press("Enter");
  await expect(page.getByText("I saved this haiku").first()).toBeVisible({ timeout: 30_000 });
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
    const x = Math.min(box.width / 2, 24),
      y = box.height / 2;
    await this.page.mouse.move(box.x + x, box.y + y, { steps: 14 });
    await this.page.waitForTimeout(160);
    await target.click({ button, position: { x, y } });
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

/**
 * Round 3's ban list, measured on what is on screen: any visible gradient, any backdrop blur, any
 * outer shadow blurred over 8px or darker than 8%, and any face other than Geist or Geist Mono.
 * The Supervisor's character (its own art) is left out. Runs in the page.
 */
function banProbe() {
  // Round 4: shadows up to 16px and 6%; blur only on the glass layers, never inside a scrolling
  // list, at most three at once; in dark, every colour with a hue is listed (brand and status
  // marks are expected there, any grey with a hue is not).
  const found: Record<string, string[]> = {
    gradient: [],
    blur: [],
    shadow: [],
    font: [],
    glassCount: [],
    tint: [],
  };
  const GLASS =
    ".sidebar-shell > nav, .agent-composer-form, [data-slot='dropdown-menu-content'], [data-slot='dropdown-menu-sub-content'], [data-slot='hover-card-content'], [data-slot='popover-content'], [data-slot='toast'], [data-slot='tooltip-content'], [data-needs-you-popup], [data-needs-you-reply] > div";
  const dark = document.documentElement.classList.contains("dark");
  let glass = 0;
  const scrolls = (element: Element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const o = getComputedStyle(parent).overflowY;
      if ((o === "auto" || o === "scroll") && parent.scrollHeight > parent.clientHeight + 1)
        return true;
    }
    return false;
  };
  const hue = (color: string) => {
    if (alpha(color) === 0) return false;
    const inner = color.slice(color.indexOf("(") + 1, -1).split("/")[0] ?? "";
    const parts = inner
      .replace(/^srgb\s+/, "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((v) => parseFloat(v));
    if (color.startsWith("oklch")) return (parts[1] ?? 0) > 0.012;
    if (color.startsWith("oklab")) return Math.hypot(parts[1] ?? 0, parts[2] ?? 0) > 0.012;
    const scale = color.startsWith("color(") ? 255 : 1;
    const [r = 0, g = 0, b = 0] = parts.map((v) => v * scale);
    return Math.max(r, g, b) - Math.min(r, g, b) > 4;
  };
  const seen = new Set<string>();
  const note = (kind: string, text: string) => {
    const key = `${kind}:${text}`;
    if (seen.has(key) || seen.size > 400) return;
    seen.add(key);
    found[kind]?.push(text);
  };
  const name = (element: Element) =>
    `${element.tagName.toLowerCase()}${[...element.attributes]
      .filter((a) => a.name.startsWith("data-") || a.name === "role" || a.name === "aria-label")
      .map((a) => `[${a.name}${a.value ? `="${a.value.slice(0, 24)}"` : ""}]`)
      .join("")}.${String(element.getAttribute("class") ?? "")
      .split(" ")
      .slice(0, 3)
      .join(".")}`;
  // Any CSS colour function: rgb(), color(srgb …), oklab(), oklch(); its alpha after "/" or as a
  // fourth rgba() argument.
  const COLOR = /(?:rgba?|color|oklab|oklch|hsla?)\([^)]*\)/g;
  const alpha = (color: string) => {
    const inner = color.slice(color.indexOf("(") + 1, -1);
    if (inner.includes("/")) return Number(inner.split("/")[1]?.trim().replace("%", "")) || 0;
    const parts = inner.split(/[\s,]+/).filter(Boolean);
    return color.startsWith("rgba") && parts.length > 3 ? Number(parts[3]) : 1;
  };
  for (const element of document.querySelectorAll("body *")) {
    if (
      element.closest(
        "[data-bot-character], [data-bot-board], [class*='supervisor-character'], svg, canvas, iframe, [data-dl-ghost]",
      )
    )
      continue;
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) continue;
    if (box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue;
    const style = getComputedStyle(element);
    if (style.visibility === "hidden" || Number(style.opacity) === 0) continue;
    for (const [pseudo, s] of [
      ["", style],
      ["::before", getComputedStyle(element, "::before")],
      ["::after", getComputedStyle(element, "::after")],
    ] as const) {
      if (pseudo && (s.content === "none" || s.content === "normal")) continue;
      // v5: the one gradient allowed is the chat's edge fade, a mask on its scroll area.
      const mask = s.maskImage || s.webkitMaskImage || "";
      if (
        mask.includes("gradient") &&
        (pseudo || !element.matches(".chat-timeline-shell > .chat-scroll"))
      )
        note("gradient", `${name(element)}${pseudo}: mask`);
      const image = s.backgroundImage;
      if (image.includes("gradient")) {
        // A gradient of one colour is a solid fill drawn the long way (the app's raised-opaque fill).
        const colors = image.match(COLOR) ?? [];
        if (colors.some((c) => alpha(c) > 0) && new Set(colors).size > 1)
          note("gradient", `${name(element)}${pseudo}`);
      }
      if (s.backdropFilter && !/^(none|blur\(0px\))$/.test(s.backdropFilter)) {
        if (pseudo || !element.matches(GLASS) || scrolls(element))
          note("blur", `${name(element)}${pseudo}: ${s.backdropFilter}`);
        else glass++;
      }
      if (dark)
        for (const color of [s.backgroundColor, pseudo ? "" : s.color].filter(Boolean))
          if (hue(color)) note("tint", `${color}: ${name(element)}${pseudo}`);
      if (s.boxShadow && s.boxShadow !== "none")
        for (const shadow of s.boxShadow.split(/,(?![^(]*\))/)) {
          const color = shadow.match(COLOR)?.[0] ?? "rgb(0,0,0)";
          const lengths = shadow
            .replace(color, "")
            .trim()
            .split(/\s+/)
            .map((v) => parseFloat(v));
          const blur = lengths[2] ?? 0;
          const a = alpha(color);
          // A hairline ring (no blur) is an edge, not a shadow; an inner shade is a shadow too.
          if (a > 0 && blur > 0 && (shadow.includes("inset") || blur > 16 || a > 0.061))
            note("shadow", `${name(element)}${pseudo}: ${shadow.trim()}`);
        }
    }
    if (
      element.childNodes.length &&
      [...element.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
    ) {
      const family = style.fontFamily.split(",")[0]?.replace(/["']/g, "").trim() ?? "";
      if (!/^Geist/.test(family)) note("font", `${family}: ${name(element)}`);
    }
  }
  if (glass > 3) found["glassCount"]?.push(String(glass));
  return found;
}
