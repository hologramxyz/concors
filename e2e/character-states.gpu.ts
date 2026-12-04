import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test, expect, type Page } from "@playwright/test";

// The supervisor character in every state, for customized bots: checks, pictures and recordings.
// Opt-in, in full Chromium with the GPU: pnpm exec playwright test --config
// playwright.character-states.config.ts. Output goes to screens/bot-character-states/.

const desktop = fileURLToPath(new URL("../apps/desktop/", import.meta.url));
const harness = fileURLToPath(new URL("./harness/character-states.tsx", import.meta.url));
const pkg = realpathSync(`${desktop}node_modules/@concors/supervisor-character/dist`);

interface ViteServer {
  close(): Promise<void>;
  resolvedUrls: { local: string[] } | null;
}
let server: ViteServer;
let origin = "";

test.beforeAll(async () => {
  const fromDesktop = createRequire(`${desktop}package.json`);
  const vite = (await import(pathToFileURL(fromDesktop.resolve("vite")).href)) as {
    createServer(config: object): Promise<ViteServer & { listen(): Promise<ViteServer> }>;
  };
  const created = await vite.createServer({
    configFile: `${desktop}vite.config.ts`,
    root: desktop,
    logLevel: "error",
    server: { port: 0, strictPort: false, host: "127.0.0.1", hmr: false, ws: false },
    // The page imports the package's main entry and its review entry; served as they are, both
    // share one copy of the package (and of three), so they share the one drawing stage.
    optimizeDeps: { exclude: ["@concors/supervisor-character"] },
    resolve: {
      alias: [
        { find: /^@concors\/supervisor-character$/, replacement: `${pkg}/index.js` },
        { find: /^@concors\/supervisor-character\/review$/, replacement: `${pkg}/review.js` },
        { find: /^@concors\/supervisor-character\/styles\.css$/, replacement: `${pkg}/styles.css` },
      ],
    },
  });
  server = await created.listen();
  origin = (server.resolvedUrls?.local[0] ?? "").replace(/\/$/, "");
});

test.afterAll(async () => {
  await server?.close();
});

// Vite's dev client only reconnects and reports to the dev server; with no websocket here it logs
// connection errors, which would hide the characters' own console output. This stand-in keeps
// what the served modules use: style injection and inert hot-update contexts.
const VITE_CLIENT = `
const styles = new Map();
export function updateStyle(id, css) {
  let style = styles.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("data-vite-dev-id", id);
    document.head.appendChild(style);
    styles.set(id, style);
  }
  style.textContent = css;
}
export function removeStyle(id) { styles.get(id)?.remove(); styles.delete(id); }
export const injectQuery = (url) => url;
export class ErrorOverlay {}
export function createHotContext() {
  const none = () => {};
  return { data: {}, accept: none, acceptExports: none, dispose: none, prune: none,
    decline: none, invalidate: none, on: none, off: none, send: none };
}
`;

async function openPage(page: Page) {
  await page.route(`${origin}/@vite/client`, (route) =>
    route.fulfill({ contentType: "text/javascript", body: VITE_CLIENT }),
  );
  await page.route(`${origin}/character-states`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><head><meta charset="UTF-8" />
<script type="module">
import RefreshRuntime from "/@react-refresh";
RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$ = () => {};
window.$RefreshSig$ = () => (type) => type;
window.__vite_plugin_react_preamble_installed__ = true;
</script></head><body><div id="root"></div>
<script type="module" src="/@fs${harness}"></script></body></html>`,
    }),
  );
  await page.goto(`${origin}/character-states`);
  await page.waitForFunction(() => !!window.characters);
}

// ---------------------------------------------------------------------------------------------
// What is tested

type State =
  | "idle"
  | "attentive"
  | "thinking"
  | "planning"
  | "working"
  | "reading"
  | "searching"
  | "waiting"
  | "needsInput"
  | "success"
  | "happy"
  | "surprised"
  | "error"
  | "recovering";
const STATES: State[] = [
  "idle",
  "attentive",
  "thinking",
  "planning",
  "working",
  "reading",
  "searching",
  "waiting",
  "needsInput",
  "success",
  "happy",
  "surprised",
  "error",
  "recovering",
];
const ONE_SHOTS: State[] = ["success", "surprised", "recovering"];
const isOneShot = (state: State) => ONE_SHOTS.includes(state);

interface Look {
  body: string;
  palette: string;
  material: string;
  face: string;
}
/** One look per body; every colour once, every face at least once, four looks per material. */
const LOOKS: Look[] = [
  { body: "supervisor", palette: "yellow", material: "solid", face: "face-01" },
  { body: "twin-capsule", palette: "stone", material: "glass", face: "face-02" },
  { body: "clover", palette: "olive", material: "fur", face: "face-03" },
  { body: "dome", palette: "terracotta", material: "solid", face: "face-04" },
  { body: "bear", palette: "blue", material: "glass", face: "face-05" },
  { body: "pebble", palette: "sky", material: "fur", face: "face-cheeky" },
  { body: "ghost", palette: "pink", material: "solid", face: "face-starry" },
  { body: "tufts", palette: "lime", material: "glass", face: "face-goofy" },
  { body: "flame", palette: "orange", material: "fur", face: "face-pleading" },
  { body: "quatrefoil", palette: "violet", material: "solid", face: "face-cheeky" },
  { body: "bomb", palette: "red", material: "glass", face: "face-starry" },
  { body: "spark", palette: "green", material: "fur", face: "face-goofy" },
];
/** The look at `index`, wrapping around. */
function lookAt(index: number): Look {
  const look = LOOKS[index % LOOKS.length];
  if (!look) throw new Error(`No look ${index}`);
  return look;
}
const MATERIAL_NAME: Record<string, string> = { solid: "Flat", glass: "Glass", fur: "Fur" };
const lookName = (look: Look) =>
  [
    look.body,
    look.palette,
    MATERIAL_NAME[look.material] ?? look.material,
    look.face.replace("face-", "face "),
  ].join(" · ");

/** The app's avatar sizes today, besides the sidebar row's (measured from its class). */
const HEADER = 20; // a bot page's header title (bot-header.tsx, BotTitle: size-[20px])
const FLOATING = 40; // the Supervisor floating at the top of its chat (BotHeader: size-[40px])
const BOARD = 200; // the customize dialog's board

const OUT = fileURLToPath(new URL("../screens/bot-character-states/", import.meta.url));
// Raw measurements behind REPORT.md (git- and prettier-ignored; cleared by the next run).
const RESULTS = fileURLToPath(new URL("../test-results/character-states/", import.meta.url));
const SCRATCH = join(tmpdir(), "concors-character-states");

interface Item {
  key: string;
  look: Look;
  state: State;
  size: number;
  settleTo?: State | undefined;
  reducedMotion?: boolean | undefined;
  bodyMotion?: boolean | undefined;
  paused?: boolean | undefined;
  caption?: string | undefined;
  group?: string | undefined;
}
interface Section {
  title?: string;
  columns: number;
  cell?: number;
  columnLabels?: string[];
  rowLabels?: string[];
  items: Item[];
}

// ---------------------------------------------------------------------------------------------
// Helpers

async function sidebarSize(page: Page) {
  return page.evaluate(() =>
    Math.round(document.querySelector("[data-size-probe]")?.getBoundingClientRect().width ?? 0),
  );
}

/** The 12 looks at 200px and at the sidebar's size, all on screen. */
function matrix(state: State, sidebar: number, extra: Partial<Item> = {}): Section[] {
  return [
    {
      columns: 6,
      items: LOOKS.map((look, i) => ({ key: `b${i}`, look, state, size: BOARD, ...extra })),
    },
    {
      columns: 12,
      cell: 24,
      items: LOOKS.map((look, i) => ({ key: `s${i}`, look, state, size: sidebar, ...extra })),
    },
  ];
}
const MATRIX_KEYS = [...LOOKS.map((_, i) => `b${i}`), ...LOOKS.map((_, i) => `s${i}`)];
const keyName = (key: string, sidebar: number) =>
  `${lookName(lookAt(Number(key.slice(1))))} @ ${key.startsWith("b") ? BOARD : sidebar}px`;

async function show(page: Page, sections: Section[], tail = 0) {
  await page.evaluate(
    ([sections, tail]) => window.characters.show(sections as never, tail as number),
    [sections, tail] as const,
  );
}

async function allReady(page: Page, count: number, timeout = 60_000) {
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll('.supervisor-character[data-material-status="ready"]').length ===
      count,
    count,
    { timeout },
  );
}

const statusOf = (page: Page, keys: string[]) =>
  page.evaluate(
    (keys) =>
      Object.fromEntries(
        keys.map((key) => {
          const el = window.characters.element(key);
          return [
            key,
            {
              state: el?.getAttribute("data-state") ?? "",
              aria: el?.getAttribute("aria-label") ?? "",
              material: el?.getAttribute("data-material-status") ?? "",
            },
          ];
        }),
      ),
    keys,
  );

const numbers = (pose: string) => (pose.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
/** The largest coordinate difference between two poses; Infinity when their shapes differ. */
function distance(a: string, b: string) {
  if (a === b) return 0;
  const x = numbers(a);
  const y = numbers(b);
  if (x.length !== y.length) return Infinity;
  let most = 0;
  for (let i = 0; i < x.length; i++) most = Math.max(most, Math.abs((x[i] ?? 0) - (y[i] ?? 0)));
  return most;
}
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
};
const round = (value: number, digits = 2) => Number(value.toFixed(digits));

/** Console errors and warnings from the page, collected for the whole test. */
function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning")
      problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}

function save(name: string, data: unknown) {
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, `${name}.json`), `${JSON.stringify(data, null, 2)}\n`);
}

/** Where a one-shot lands when played after `previous`. */
const landing = (state: State, previous: State): State =>
  state === "success" ? "idle" : state === "recovering" ? "working" : previous;

// ---------------------------------------------------------------------------------------------
// Checks, light theme. Every check is soft, so one failure does not hide the rest; each test saves
// its measurements under test-results/character-states/ for REPORT.md.

test.describe("checks", () => {
  test.use({ colorScheme: "light" });

  test("every state draws, reports itself, differs from idle and keeps moving", async ({
    page,
  }) => {
    const problems = watchConsole(page);
    await openPage(page);
    const sidebar = await sidebarSize(page);
    await show(page, matrix("idle", sidebar));
    await allReady(page, 24);
    await page.waitForTimeout(1500);
    const idle = await page.evaluate(
      (keys) => window.characters.sample(keys, 4000, 200),
      MATRIX_KEYS,
    );
    const labels = await page.evaluate(() => window.characters.labels);
    const report: Record<string, unknown> = { sidebar };
    let previous: State = "idle";
    for (const state of STATES) {
      await page.evaluate(() => window.characters.clearLogs());
      await page.evaluate((state) => window.characters.patchAll({ state }), state);
      await page.waitForTimeout(200);
      const shown = await page.evaluate(() => window.characters.logs.states);
      const early = await statusOf(page, MATRIX_KEYS);
      const entry: Record<string, unknown> = {};
      for (const key of MATRIX_KEYS) {
        const at = keyName(key, sidebar);
        // It reports the state it was given (a one-shot may already be on its way to landing).
        // (Idle comes first: the characters already show it, so nothing changes.)
        expect
          .soft(
            state === "idle"
              ? early[key]?.state === "idle"
              : shown.some((s) => s.key === key && s.state === state),
            `${at} ${state} shown`,
          )
          .toBe(true);
        expect
          .soft(early[key]?.aria, `${at} ${state} name`)
          .toBe(`Bot, ${labels[state]?.toLowerCase()}`);
      }
      if (isOneShot(state)) {
        await page.waitForTimeout(2600);
        const settles = await page.evaluate(() => window.characters.logs.settles);
        const states = await page.evaluate(() => window.characters.logs.states);
        const after = await statusOf(page, MATRIX_KEYS);
        const expected = landing(state, previous);
        const durations: number[] = [];
        for (const key of MATRIX_KEYS) {
          const at = keyName(key, sidebar);
          const settle = settles.find((s) => s.key === key);
          const start = states.find((s) => s.key === key && s.state === state);
          expect.soft(settle?.landed, `${at} ${state} lands`).toBe(expected);
          expect.soft(after[key]?.state, `${at} ${state} shows its landing`).toBe(expected);
          expect.soft(after[key]?.material, `${at} ${state} drawn`).toBe("ready");
          if (settle && start) durations.push(settle.t - start.t);
        }
        entry["lands"] = expected;
        entry["durationMs"] = {
          min: round(Math.min(...durations), 0),
          max: round(Math.max(...durations), 0),
        };
      } else {
        previous = state;
        await page.waitForTimeout(2300);
        const samples = await page.evaluate(
          (keys) => window.characters.sample(keys, 5000, 250),
          MATRIX_KEYS,
        );
        const after = await statusOf(page, MATRIX_KEYS);
        const fromIdle: Record<string, number> = {};
        const still: string[] = [];
        for (const key of MATRIX_KEYS) {
          const at = keyName(key, sidebar);
          const poses = samples[key] ?? [];
          expect.soft(after[key]?.state, `${at} ${state} holds`).toBe(state);
          expect.soft(after[key]?.material, `${at} ${state} drawn`).toBe("ready");
          // Keeps moving: the pose changes in both halves of the five seconds.
          const half = Math.floor(poses.length / 2);
          const moving =
            new Set(poses.slice(0, half)).size > 1 && new Set(poses.slice(half)).size > 1;
          if (!moving) still.push(at);
          expect.soft(moving, `${at} ${state} keeps moving`).toBe(true);
          if (state !== "idle") {
            // Differs from idle: typically (the median sample) farther than a design unit from
            // every idle pose of the same character.
            const near = poses.map((pose) =>
              Math.min(...(idle[key] ?? []).map((other) => distance(pose, other))),
            );
            fromIdle[at] = round(median(near));
            expect.soft(median(near), `${at} ${state} differs from idle`).toBeGreaterThan(1);
          }
        }
        const values = Object.values(fromIdle);
        if (values.length)
          entry["distanceFromIdle"] = {
            min: round(Math.min(...values)),
            minAt: Object.entries(fromIdle).sort((a, b) => a[1] - b[1])[0]?.[0],
          };
        entry["still"] = still;
      }
      report[state] = entry;
    }
    report["console"] = problems;
    save("states", report);
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });

  test("changing the look mid-state does not restart it", async ({ page }) => {
    test.setTimeout(10 * 60_000);
    const problems = watchConsole(page);
    await openPage(page);
    const sidebar = await sidebarSize(page);
    await show(page, matrix("working", sidebar));
    await allReady(page, 24);
    const report: Record<string, unknown> = {};
    const lookOf = (key: string) => lookAt(Number(key.slice(1)));
    const other = (key: string) => lookAt(Number(key.slice(1)) + 5);
    const setLooks = (change: Record<string, Look>) =>
      page.evaluate((change) => {
        for (const [key, look] of Object.entries(change)) window.characters.patch(key, { look });
      }, change);
    const restore = async () => {
      await setLooks(Object.fromEntries(MATRIX_KEYS.map((key) => [key, lookOf(key)])));
      await allReady(page, 24);
    };
    for (const state of ONE_SHOTS) {
      const control: Record<string, number> = {};
      for (const aspect of [null, "body", "palette", "material", "face"] as const) {
        await page.evaluate(() => window.characters.patchAll({ state: "working" }));
        await page.waitForTimeout(1500);
        // Timed from the moment the state is set: a one-shot played again on the same character
        // does not show itself in data-state (see the next test), so its start is not logged.
        const t0 = await page.evaluate((state) => {
          window.characters.clearLogs();
          window.characters.patchAll({ state });
          return performance.now();
        }, state);
        await page.waitForTimeout(500);
        if (aspect)
          await setLooks(
            Object.fromEntries(
              MATRIX_KEYS.map((key) => [
                key,
                { ...lookOf(key), [aspect]: other(key)[aspect] } as Look,
              ]),
            ),
          );
        await page.waitForTimeout(2300);
        const settles = await page.evaluate(() => window.characters.logs.settles);
        const shifts: number[] = [];
        for (const key of MATRIX_KEYS) {
          const at = keyName(key, sidebar);
          const mine = settles.filter((s) => s.key === key);
          const settle = mine[0];
          // Played once: a restarted one-shot would settle late, or (replaced) never.
          expect
            .soft(mine.length, `${at} ${state} with ${aspect ?? "no"} change settles once`)
            .toBe(1);
          expect
            .soft(settle?.landed, `${at} ${state} with ${aspect ?? "no"} change lands`)
            .toBe(landing(state, "working"));
          if (!settle) continue;
          const duration = settle.t - t0;
          if (!aspect) control[key] = duration;
          else {
            const shift = duration - (control[key] ?? duration);
            shifts.push(shift);
            expect
              .soft(Math.abs(shift), `${at} ${state} lands on time after a ${aspect} change`)
              .toBeLessThanOrEqual(100);
          }
        }
        report[`${state}/${aspect ?? "control"}`] = aspect
          ? { shiftMs: { min: round(Math.min(...shifts), 0), max: round(Math.max(...shifts), 0) } }
          : {
              durationMs: {
                min: round(Math.min(...Object.values(control)), 0),
                max: round(Math.max(...Object.values(control)), 0),
              },
            };
        if (aspect) await restore();
      }
    }
    // A persistent state keeps going: no other state in between, and the same state after.
    for (const aspect of ["body", "palette", "material", "face"] as const) {
      await page.evaluate(() => window.characters.patchAll({ state: "thinking" }));
      await page.waitForTimeout(1500);
      await page.evaluate(() => window.characters.clearLogs());
      await setLooks(
        Object.fromEntries(
          MATRIX_KEYS.map((key) => [key, { ...lookOf(key), [aspect]: other(key)[aspect] } as Look]),
        ),
      );
      await page.waitForTimeout(1500);
      const states = await page.evaluate(() => window.characters.logs.states);
      const after = await statusOf(page, MATRIX_KEYS);
      for (const key of MATRIX_KEYS) {
        const at = keyName(key, sidebar);
        expect
          .soft(
            states.filter((s) => s.key === key),
            `${at} thinking, ${aspect} change`,
          )
          .toEqual([]);
        expect.soft(after[key]?.state, `${at} thinking after a ${aspect} change`).toBe("thinking");
      }
      await restore();
    }
    report["rootReplacements"] = await page.evaluate(() => window.characters.logs.roots.length);
    report["console"] = problems;
    save("look-changes", report);
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });

  test("a one-shot played again reports itself again", async ({ page }) => {
    const problems = watchConsole(page);
    await openPage(page);
    const sidebar = await sidebarSize(page);
    await show(page, matrix("working", sidebar));
    await allReady(page, 24);
    const report: Record<string, unknown> = {};
    for (const state of ONE_SHOTS)
      for (const round of [1, 2]) {
        await page.evaluate(() => window.characters.patchAll({ state: "working" }));
        await page.waitForTimeout(1500);
        await page.evaluate((state) => window.characters.patchAll({ state }), state);
        await page.waitForTimeout(300);
        const now = await statusOf(page, MATRIX_KEYS);
        // It still plays (the eyes move as much as the first time) and lands on time; only what
        // it reports is checked here.
        const wrong = MATRIX_KEYS.filter((key) => now[key]?.state !== state);
        for (const key of MATRIX_KEYS)
          expect
            .soft(
              now[key]?.state,
              `${keyName(key, sidebar)} ${state}, played ${round === 1 ? "first" : "again"}`,
            )
            .toBe(state);
        report[`${state} #${round}`] = {
          reported: [...new Set(MATRIX_KEYS.map((key) => now[key]?.aria))],
          wrong: wrong.length,
        };
        await page.waitForTimeout(2200);
      }
    report["console"] = problems;
    save("one-shot-again", report);
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });

  test("ten quick changes end on the last, with no flash of a default face", async ({ page }) => {
    const problems = watchConsole(page);
    await openPage(page);
    const sidebar = await sidebarSize(page);
    // The default face: each character's very first pose, before any state has moved it.
    const first = await page.evaluate(
      async ([sections, keys]) => {
        const seen: Record<string, string> = {};
        window.characters.show(sections as never);
        const end = performance.now() + 10_000;
        while (performance.now() < end && Object.keys(seen).length < keys.length) {
          for (const key of keys) {
            if (seen[key]) continue;
            const pose = window.characters.pose(key);
            if (pose) seen[key] = pose;
          }
          await new Promise(requestAnimationFrame);
        }
        return seen;
      },
      [matrix("idle", sidebar), MATRIX_KEYS] as const,
    );
    await allReady(page, 24);
    await page.evaluate(() => window.characters.patchAll({ state: "working" }));
    await page.waitForTimeout(2500);
    const sequence: State[] = [
      "thinking",
      "error",
      "happy",
      "reading",
      "searching",
      "planning",
      "waiting",
      "attentive",
      "working",
      "needsInput",
    ];
    // Every frame while the ten changes play (60ms apart) and for a second after, how close each
    // character comes to its default face; and the same while it simply works, for comparison.
    const watch = (changes: State[]) =>
      page.evaluate(
        async ([keys, first, changes]) => {
          const numbers = (pose: string) =>
            (pose.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
          const reference = Object.fromEntries(
            Object.entries(first).map(([key, pose]) => [key, numbers(pose)]),
          );
          const closest: Record<string, number> = {};
          let frames = 0;
          window.characters.clearLogs();
          changes.forEach((state, i) =>
            setTimeout(() => window.characters.patchAll({ state }), i * 60),
          );
          const end = performance.now() + changes.length * 60 + 1000;
          while (performance.now() < end) {
            frames++;
            for (const key of keys) {
              const now = numbers(window.characters.pose(key));
              const ref = reference[key] ?? [];
              let most = now.length === ref.length ? 0 : Infinity;
              for (let i = 0; i < now.length && most !== Infinity; i++)
                most = Math.max(most, Math.abs((now[i] ?? 0) - (ref[i] ?? 0)));
              closest[key] = Math.min(closest[key] ?? Infinity, most);
            }
            await new Promise(requestAnimationFrame);
          }
          return { closest, frames, states: window.characters.logs.states };
        },
        [MATRIX_KEYS, first, changes] as const,
      );
    const calm = await watch([]);
    const quick = await watch(sequence);
    await page.waitForTimeout(500);
    const after = await statusOf(page, MATRIX_KEYS);
    for (const key of MATRIX_KEYS) {
      const at = keyName(key, sidebar);
      expect.soft(after[key]?.state, `${at} ends on the last change`).toBe("needsInput");
      const seen = quick.states.filter((s) => s.key === key).map((s) => s.state);
      expect.soft(seen.at(-1), `${at} last state shown`).toBe("needsInput");
      expect.soft(seen.includes("idle"), `${at} never shows idle in between`).toBe(false);
      // No frame returns to the default face's exact geometry.
      expect.soft(quick.closest[key] ?? 0, `${at} no default face`).toBeGreaterThan(0.05);
    }
    save("quick-changes", {
      frames: quick.frames,
      closestToDefault: Object.fromEntries(
        MATRIX_KEYS.map((key) => [
          keyName(key, sidebar),
          { quick: round(quick.closest[key] ?? 0), calm: round(calm.closest[key] ?? 0) },
        ]),
      ),
      statesShown: Object.fromEntries(
        MATRIX_KEYS.slice(0, 2).map((key) => [
          key,
          quick.states.filter((s) => s.key === key).map((s) => s.state),
        ]),
      ),
      console: problems,
    });
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });

  test("with reduced motion each state holds one still pose and one-shots still land", async ({
    page,
  }) => {
    const problems = watchConsole(page);
    await openPage(page);
    const sidebar = await sidebarSize(page);
    await show(page, matrix("idle", sidebar, { reducedMotion: true }));
    await allReady(page, 24);
    await page.waitForTimeout(1500);
    const report: Record<string, unknown> = {};
    const held: Record<string, Record<string, string>> = {};
    let previous: State = "idle";
    for (const state of STATES) {
      await page.evaluate(() => window.characters.clearLogs());
      await page.evaluate((state) => window.characters.patchAll({ state }), state);
      await page.waitForTimeout(2000);
      const draws = await page.evaluate(() => window.characters.stage()?.draws ?? 0);
      const samples = await page.evaluate(
        (keys) => window.characters.sample(keys, 2500, 125),
        MATRIX_KEYS,
      );
      const redraws = (await page.evaluate(() => window.characters.stage()?.draws ?? 0)) - draws;
      const entry: Record<string, unknown> = { bodyRedraws: redraws };
      if (isOneShot(state)) {
        await page.waitForTimeout(500);
        const settles = await page.evaluate(() => window.characters.logs.settles);
        const states = await page.evaluate(() => window.characters.logs.states);
        const durations: number[] = [];
        for (const key of MATRIX_KEYS) {
          const at = keyName(key, sidebar);
          const settle = settles.find((s) => s.key === key);
          const start = states.find((s) => s.key === key && s.state === state);
          expect
            .soft(settle?.landed, `${at} ${state} lands (reduced motion)`)
            .toBe(landing(state, previous));
          if (settle && start) {
            durations.push(settle.t - start.t);
            expect
              .soft(settle.t - start.t, `${at} ${state} lands after 1.6s`)
              .toBeGreaterThanOrEqual(1590);
          }
        }
        entry["durationMs"] = {
          min: round(Math.min(...durations), 0),
          max: round(Math.max(...durations), 0),
        };
      } else {
        previous = state;
        expect.soft(redraws, `${state}: no body redraws with reduced motion`).toBe(0);
        const shares: number[] = [];
        const looser: string[] = [];
        for (const key of MATRIX_KEYS) {
          const at = keyName(key, sidebar);
          const poses = samples[key] ?? [];
          // The held pose: the sample with the most others within 0.1 design units of it (the
          // springs keep settling by tiny amounts, which no one can see).
          const near = poses.map(
            (pose) => poses.filter((other) => distance(pose, other) <= 0.1).length,
          );
          const best = near.indexOf(Math.max(...near));
          const mode = poses[best] ?? "";
          const count = near[best] ?? 0;
          shares.push(count / Math.max(1, poses.length));
          if (count / Math.max(1, poses.length) < 0.7)
            looser.push(`${at}: ${round(count / poses.length)}`);
          // One pose, apart from the (slower) blinks.
          expect
            .soft(count / Math.max(1, poses.length), `${at} ${state} holds one pose`)
            .toBeGreaterThanOrEqual(0.7);
          (held[key] ??= {})[state] = mode;
        }
        entry["heldShare"] = { min: round(Math.min(...shares)), below: looser };
      }
      report[state] = entry;
    }
    // Each still pose says something different from idle's.
    const differs: Record<string, number> = {};
    for (const state of STATES.filter((s) => !isOneShot(s) && s !== "idle"))
      for (const key of MATRIX_KEYS) {
        const d = distance(held[key]?.[state] ?? "", held[key]?.["idle"] ?? "");
        differs[`${keyName(key, sidebar)} ${state}`] = round(d);
        expect
          .soft(d, `${keyName(key, sidebar)} ${state} still pose differs from idle`)
          .toBeGreaterThan(0.5);
      }
    report["stillPoseDistanceFromIdle"] = Object.entries(differs)
      .sort((a, b) => a[1] - b[1])
      .slice(0, 8);
    report["console"] = problems;
    save("reduced-motion", report);
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });

  test("a character out of view stops drawing and resumes when back", async ({ page }) => {
    const problems = watchConsole(page);
    await openPage(page);
    const sidebar = await sidebarSize(page);
    await show(page, matrix("working", sidebar), 4000);
    await allReady(page, 24);
    await page.waitForTimeout(1500);
    const read = () =>
      page.evaluate((keys) => {
        const poses = Object.fromEntries(keys.map((key) => [key, window.characters.pose(key)]));
        const fps = Object.fromEntries(
          keys.map((key) => [key, window.characters.handle(key)?.getStats().fps ?? -1]),
        );
        return { poses, fps, draws: window.characters.stage()?.draws ?? 0 };
      }, MATRIX_KEYS);
    const visible = await read();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(1500);
    const hidden = await read();
    await page.waitForTimeout(1500);
    const hiddenLater = await read();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(1500);
    const back = await read();
    await page.waitForTimeout(1000);
    const backLater = await read();
    const offscreenDraws = hiddenLater.draws - hidden.draws;
    expect.soft(offscreenDraws, "no body draws while out of view").toBe(0);
    expect.soft(backLater.draws - back.draws, "bodies draw again when back").toBeGreaterThan(0);
    for (const key of MATRIX_KEYS) {
      const at = keyName(key, sidebar);
      expect.soft(hiddenLater.poses[key], `${at} eyes stop out of view`).toBe(hidden.poses[key]);
      expect
        .soft(backLater.poses[key], `${at} eyes move again when back`)
        .not.toBe(back.poses[key]);
      expect.soft(back.fps[key] ?? 0, `${at} frame loop runs when back`).toBeGreaterThan(0);
    }
    save("offscreen", {
      fpsVisible: Object.values(visible.fps),
      fpsOutOfView: Object.values(hiddenLater.fps),
      fpsBack: Object.values(back.fps),
      bodyDrawsOutOfView: offscreenDraws,
      bodyDrawsBackPerSecond: backLater.draws - back.draws,
      console: problems,
    });
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });

  test("sixteen bots at sidebar size: frame time and body redraws", async ({ page }) => {
    test.setTimeout(10 * 60_000);
    const problems = watchConsole(page);
    await openPage(page);
    const sidebar = await sidebarSize(page);
    const report: Record<string, unknown> = {
      sidebar,
      gpu: "",
    };
    for (const set of ["solid", "glass", "fur", "mixed"] as const) {
      for (const bodyMotion of [true, false]) {
        await show(page, sixteen(set, sidebar, bodyMotion));
        await allReady(page, 16);
        await page.waitForTimeout(2500);
        const measured = await page.evaluate(async () => {
          const keys = Array.from({ length: 16 }, (_, i) => `m${i}`);
          const intervals: number[] = [];
          const start = window.characters.stage()?.draws ?? 0;
          let last = performance.now();
          const began = last;
          let frameMs = 0;
          let frames = 0;
          while (performance.now() - began < 5000) {
            await new Promise(requestAnimationFrame);
            const now = performance.now();
            intervals.push(now - last);
            last = now;
            if (++frames % 30 === 0)
              frameMs = keys.reduce(
                (sum, key) => sum + (window.characters.handle(key)?.getStats().frameMs ?? 0),
                0,
              );
          }
          const seconds = (performance.now() - began) / 1000;
          return {
            intervals,
            draws: ((window.characters.stage()?.draws ?? 0) - start) / seconds,
            frameMs,
            gpu: window.characters.stage()?.gpu ?? "",
          };
        });
        report["gpu"] = measured.gpu;
        const mean = measured.intervals.reduce((a, b) => a + b, 0) / measured.intervals.length;
        report[`${MATERIAL_NAME[set] ?? "Mixed"} / body motion ${bodyMotion ? "on" : "off"}`] = {
          frameIntervalMeanMs: round(mean, 1),
          frameIntervalP95Ms: round(percentile(measured.intervals, 0.95), 1),
          mainThreadPerFrameMs: round(measured.frameMs),
          bodyRedrawsPerSecondPerBot: round(measured.draws / 16, 1),
        };
      }
    }
    report["console"] = problems;
    save("sixteen", report);
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });
});

/** 16 bots (the app's limit) at the sidebar's size, each in a different state. */
function sixteen(set: "solid" | "glass" | "fur" | "mixed", size: number, bodyMotion = true) {
  const states: State[] = [...STATES, "working", "needsInput"];
  return [
    {
      columns: 16,
      cell: 72,
      items: states.map((state, i) => {
        const look = lookAt(i);
        return {
          key: `m${i}`,
          look: set === "mixed" ? look : { ...look, material: set },
          state,
          size,
          bodyMotion,
          caption: state,
        };
      }),
    },
  ];
}

// ---------------------------------------------------------------------------------------------
// Pictures, light and dark.

for (const scheme of ["light", "dark"] as const) {
  test.describe(`pictures, ${scheme}`, () => {
    test.use({ colorScheme: scheme });

    test(`contact sheet (${scheme})`, async ({ page }) => {
      const problems = watchConsole(page);
      await page.setViewportSize({ width: 1960, height: 1560 });
      await openPage(page);
      const items: Item[] = LOOKS.flatMap((look, row) =>
        STATES.map((_, column) => ({
          key: `c${row}-${column}`,
          look,
          state: "idle" as State,
          size: 96,
          bodyMotion: false,
        })),
      );
      await show(page, [
        {
          columns: STATES.length,
          cell: 104,
          columnLabels: await page.evaluate(
            (states) => states.map((s) => window.characters.labels[s] ?? s),
            STATES,
          ),
          rowLabels: LOOKS.map(lookName),
          items,
        },
      ]);
      await allReady(page, items.length, 120_000);
      await freezeInStates(page, (key) => STATES[Number(key.split("-")[1])] ?? "idle");
      await page.screenshot({ path: join(OUT, `contact-sheet-${scheme}.png`), fullPage: true });
      save(`contact-sheet-${scheme}`, { console: problems });
      expect.soft(problems, "console errors and warnings").toEqual([]);
    });

    test(`small sizes (${scheme})`, async ({ page }) => {
      const problems = watchConsole(page);
      await page.setViewportSize({ width: 1360, height: 1100 });
      await openPage(page);
      const sidebar = await sidebarSize(page);
      const shown: State[] = ["idle", "working", "needsInput", "error"];
      const sizes = [sidebar, HEADER, FLOATING];
      const columns = shown.flatMap((state) => sizes.map((size) => ({ state, size })));
      const items: Item[] = LOOKS.flatMap((look, row) =>
        columns.map(({ size }, column) => ({
          key: `z${row}-${column}`,
          look,
          state: "idle" as State,
          size,
          bodyMotion: false,
        })),
      );
      await show(page, [
        {
          columns: columns.length,
          cell: 56,
          columnLabels: await page.evaluate(
            (columns) =>
              columns.map(({ state, size }) => `${window.characters.labels[state]} ${size}`),
            columns,
          ),
          rowLabels: LOOKS.map(lookName),
          items,
        },
      ]);
      await allReady(page, items.length, 120_000);
      await freezeInStates(page, (key) => columns[Number(key.split("-")[1])]?.state ?? "idle");
      await page.screenshot({ path: join(OUT, `small-sizes-${scheme}.png`), fullPage: true });
      save(`small-sizes-${scheme}`, { sizes, console: problems });
      expect.soft(problems, "console errors and warnings").toEqual([]);
    });
  });
}

/**
 * Puts each character in its state and pauses it once its entrance has played (a one-shot at
 * 0.6s, in the middle of it), so the picture shows every state at once.
 */
async function freezeInStates(page: Page, stateOf: (key: string) => State) {
  const keys = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-cell]")].map(
      (el) => el.dataset["cell"] ?? "",
    ),
  );
  const plan = Object.fromEntries(keys.map((key) => [key, stateOf(key)]));
  await page.evaluate(
    async ([plan, oneShots]) => {
      for (const [key, state] of Object.entries(plan)) window.characters.patch(key, { state });
      const pause = (which: (state: State) => boolean) => {
        for (const [key, state] of Object.entries(plan))
          if (which(state)) window.characters.patch(key, { paused: true });
      };
      await new Promise((resolve) => setTimeout(resolve, 600));
      pause((state) => oneShots.includes(state));
      await new Promise((resolve) => setTimeout(resolve, 1900));
      pause((state) => !oneShots.includes(state));
    },
    [plan, ONE_SHOTS] as const,
  );
  await page.waitForTimeout(1500);
}

// ---------------------------------------------------------------------------------------------
// Recordings, in full Chromium with the GPU, from the page's screencast at up to 60fps.

const SEQUENCE = [
  ["idle", 2000],
  ["starting", 2500],
  ["working", 3000],
  ["needs_input", 3500],
  ["working", 2500],
  ["done", 3000],
  ["working", 2500],
  ["failed", 3500],
  ["interrupted", 3000],
] as const;

async function record(page: Page, name: string, play: () => Promise<void>) {
  const cdp = await page.context().newCDPSession(page);
  const frames: { data: Buffer; t: number }[] = [];
  cdp.on("Page.screencastFrame", (frame) => {
    frames.push({ data: Buffer.from(frame.data, "base64"), t: frame.metadata.timestamp ?? 0 });
    void cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  await play();
  await cdp.send("Page.stopScreencast");
  await cdp.detach();
  // Each frame lasts until the next one arrived; the video is written at a constant 60fps.
  const dir = join(SCRATCH, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const list: string[] = [];
  frames.forEach((frame, i) => {
    const file = join(dir, `${String(i).padStart(5, "0")}.jpg`);
    writeFileSync(file, frame.data);
    const next = frames[i + 1]?.t ?? frame.t + 1 / 60;
    list.push(`file '${file}'`, `duration ${Math.max(1 / 120, next - frame.t).toFixed(4)}`);
  });
  const last = frames.at(-1);
  if (last) list.push(`file '${join(dir, `${String(frames.length - 1).padStart(5, "0")}.jpg`)}'`);
  writeFileSync(join(dir, "list.txt"), `${list.join("\n")}\n`);
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      join(dir, "list.txt"),
      "-vf",
      "fps=60,pad=ceil(iw/2)*2:ceil(ih/2)*2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "18",
      join(OUT, `${name}.mp4`),
    ],
    { stdio: "inherit" },
  );
  const span = (last?.t ?? 0) - (frames[0]?.t ?? 0);
  const gaps = frames.slice(1).map((frame, i) => (frame.t - (frames[i]?.t ?? frame.t)) * 1000);
  return {
    frames: frames.length,
    seconds: round(span, 1),
    capturedFps: round(frames.length / Math.max(span, 0.001), 1),
    longestGapMs: round(Math.max(0, ...gaps), 0),
  };
}

test.describe("recordings", () => {
  test.use({ colorScheme: "light" });

  for (const [material, index] of [
    ["flat", 0],
    ["glass", 4],
    ["fur", 5],
  ] as const) {
    test(`status sequence, ${material}`, async ({ page }) => {
      test.setTimeout(5 * 60_000);
      const problems = watchConsole(page);
      await page.setViewportSize({ width: 420, height: 300 });
      await openPage(page);
      const sidebar = await sidebarSize(page);
      const look = lookAt(index);
      await show(page, [
        {
          columns: 2,
          cell: BOARD,
          items: [
            { key: "big", look, state: "idle", size: BOARD, group: "agent", caption: "idle" },
            {
              key: "small",
              look,
              state: "idle",
              size: sidebar,
              group: "agent",
              caption: `${sidebar}px`,
            },
          ],
        },
      ]);
      await allReady(page, 2);
      await page.waitForTimeout(1500);
      await page.evaluate(() => window.characters.clearLogs());
      const timeline: { status: string; at: number }[] = [];
      const t0 = Date.now();
      const stats = await record(page, `status-sequence-${material}`, async () => {
        for (const [status, hold] of SEQUENCE) {
          timeline.push({ status, at: round((Date.now() - t0) / 1000, 1) });
          await page.evaluate((status) => {
            window.characters.status("agent", status as never);
            window.characters.patch("big", { caption: `status: ${status}` });
          }, status);
          await page.waitForTimeout(hold);
        }
      });
      const states = await page.evaluate(() => window.characters.logs.states);
      const shown = (key: string) => states.filter((s) => s.key === key).map((s) => s.state);
      // What the adapter shows for this sequence (docs/task-events.md): done plays Success and
      // lands in Idle; interrupted (waiting.started) cannot replace the sticky Error before it.
      const expected = [
        "attentive",
        "working",
        "needsInput",
        "working",
        "success",
        "idle",
        "working",
        "error",
      ];
      expect.soft(shown("big"), "200px states shown").toEqual(expected);
      expect.soft(shown("small"), "sidebar states shown").toEqual(expected);
      save(`status-sequence-${material}`, {
        look: lookName(look),
        recording: stats,
        timeline,
        shown: shown("big"),
        console: problems,
      });
      expect.soft(problems, "console errors and warnings").toEqual([]);
    });
  }

  test("sixteen bots", async ({ page }) => {
    test.setTimeout(5 * 60_000);
    const problems = watchConsole(page);
    await page.setViewportSize({ width: 1420, height: 150 });
    await openPage(page);
    const sidebar = await sidebarSize(page);
    await show(page, sixteen("mixed", sidebar));
    await allReady(page, 16);
    await page.waitForTimeout(1500);
    const stats = await record(page, "sixteen-bots", () => page.waitForTimeout(8000));
    save("sixteen-bots-recording", { recording: stats, console: problems });
    expect.soft(problems, "console errors and warnings").toEqual([]);
  });
});
