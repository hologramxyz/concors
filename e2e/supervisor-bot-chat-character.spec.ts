import type { Locator, Page } from "@playwright/test";
import { test, expect, signedIn } from "./signed-in.ts";
import { chooseProvider } from "./support/agents.ts";
import { seedSupervisorWorkspaces } from "./support/supervisor-fixture.ts";

/**
 * Holds the daemon's messages to the page from the first one `match` accepts, so each moment of a
 * turn lasts long enough to check; `release` lets them through, up to one or all. Released up to
 * one, it holds everything after it, whenever that arrives, until released again: a fast reply
 * can never slip through between two checks.
 */
function holdFrames(page: Page) {
  const gate = {
    match: null as ((frame: string) => boolean) | null,
    queue: [] as string[],
    send: null as ((frame: string) => void) | null,
    release(until?: (frame: string) => boolean) {
      while (gate.queue.length) {
        const frame = gate.queue.shift() as string;
        gate.send?.(frame);
        if (until?.(frame)) {
          gate.match = () => true;
          return;
        }
      }
      gate.match = null;
    },
  };
  return page
    .routeWebSocket(/127\.0\.0\.1:7429\/ws/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((message) => server.send(message));
      gate.send = (frame) => ws.send(frame);
      server.onMessage((message) => {
        const text = typeof message === "string" ? message : message.toString();
        if (gate.match && (gate.queue.length || gate.match(text))) gate.queue.push(text);
        else ws.send(message);
      });
    })
    .then(() => gate);
}

/** A message long enough to wrap, and a link with nowhere to break. */
const LONG_MESSAGE =
  "Could you look over the pricing page copy and tell me whether the plans read clearly for a new visitor who has never seen the product before today";
const UNBROKEN = `https://example.com/${"a1b2c3d4".repeat(24)}`;

type Watched = Window & { characterStates?: string[]; latestCharacter?: () => string };

/**
 * Every state the latest group's character shows, recorded in the page: its state while it acts,
 * "still" once it stands still, "gone" with no group. `window.latestCharacter` reads it now.
 */
async function watchCharacter(page: Page) {
  await page.evaluate(() => {
    const w = window as Watched;
    w.latestCharacter = () => {
      const groups = document.querySelectorAll('[data-testid="supervisor-page"] [data-bot-group]');
      const mark = groups[groups.length - 1]?.querySelector("[data-group-character]");
      if (!mark) return "gone";
      if (mark.getAttribute("data-group-character") === "still") return "still";
      return (
        mark.querySelector("[data-acting] .supervisor-character")?.getAttribute("data-state") ?? "?"
      );
    };
    const seen: string[] = [];
    w.characterStates = seen;
    const note = () => {
      const now = w.latestCharacter?.() ?? "?";
      if (seen.at(-1) !== now) seen.push(now);
    };
    note();
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-state", "data-group-character"],
    });
  });
}
const statesSeen = (page: Page) => page.evaluate(() => (window as Watched).characterStates ?? []);

const forgetStates = (page: Page) =>
  page.evaluate(() => {
    const w = window as Watched;
    if (w.characterStates) w.characterStates.length = 0;
  });

/** Whether `target` looks the same over a second: two pictures of it, one second apart. */
async function standsStill(target: Locator) {
  const first = await target.screenshot({ animations: "allow" });
  await target.page().waitForTimeout(1000);
  const second = await target.screenshot({ animations: "allow" });
  return first.equals(second);
}

/**
 * Each of the bot's groups: its name lines, its characters, the character's box, and the
 * group's content (its last line's box, and its foot).
 */
function groupsOf(scope: Locator) {
  return scope.locator("[data-bot-group]").evaluateAll((groups) =>
    groups.map((group) => {
      const mark = group.querySelector("[data-bot-gutter] > *")?.getBoundingClientRect();
      const content = group.querySelector("[data-bot-group-content]")?.getBoundingClientRect();
      const rows = group.querySelectorAll("[data-bot-group-content] > div > *");
      const last = rows[rows.length - 1]?.getBoundingClientRect();
      return {
        names: [...group.querySelectorAll("[data-bot-group-name]")].map((n) => n.textContent),
        characters: group.querySelectorAll("[data-bot-gutter] > *").length,
        still: group.querySelector("[data-group-character]")?.getAttribute("data-group-character"),
        mark: mark && { x: mark.x, width: mark.width, height: mark.height, bottom: mark.bottom },
        content: content && { left: content.left, bottom: content.bottom },
        last: last && { top: last.top, bottom: last.bottom },
        gap: Number.parseFloat(getComputedStyle(group).columnGap),
      };
    }),
  );
}

/**
 * The room between the chat's rows, rounded to 0.01px: `rows` between the column's own rows (a
 * bot's groups and the person's messages, or every message elsewhere); in each group, `items`
 * between its rows (the last to a turn's own "Worked for" is `workedFor`), `name` from the name
 * line to the first row, and `copy` from a reply's text to its copy row.
 */
function spacing(scope: Locator) {
  return scope.getByRole("log").evaluate((log) => {
    const round = (n: number) => Math.round(n * 100) / 100;
    const box = (element: Element) => element.getBoundingClientRect();
    const between = (list: Element[]) =>
      list.slice(1).map((row, i) => round(box(row).top - box(list[i] as Element).bottom));
    const rows = [...(log.querySelector(".max-w-chat")?.children ?? [])];
    const items: number[] = [];
    const workedFor: number[] = [];
    for (const list of log.querySelectorAll("[data-bot-group-content] > div")) {
      const kids = [...list.children];
      for (const [i, gap] of between(kids).entries())
        (kids[i + 1]?.textContent?.startsWith("Worked for") ? workedFor : items).push(gap);
    }
    const name = [...log.querySelectorAll("[data-bot-group-name]")].map((line) => {
      const first = line.nextElementSibling?.firstElementChild;
      return first ? round(box(first).top - box(line).bottom) : NaN;
    });
    const copy = [...log.querySelectorAll("[data-bot-group] article")].flatMap((article) => {
      const text = article.querySelector(".chat-markdown");
      const row = text?.nextElementSibling;
      return text && row ? [round(box(row).top - box(text).bottom)] : [];
    });
    return { rows: between(rows), items, workedFor, name, copy };
  });
}

/**
 * The person's message bubbles: their width, the most they may take (today's width, 90% of the
 * chat's column), how far from the column's right edge, and whether anything spills out.
 */
function bubbles(scope: Locator) {
  return scope.locator("[data-user-message] article").evaluateAll((all) =>
    all.map((bubble) => {
      const column = bubble.closest(".max-w-chat")?.getBoundingClientRect();
      const box = bubble.getBoundingClientRect();
      return {
        text: bubble.textContent ?? "",
        width: Math.round(box.width * 100) / 100,
        max: Math.round((column?.width ?? 0) * 0.9 * 100) / 100,
        right: Math.round(((column?.right ?? 0) - box.right) * 100) / 100,
        spills: bubble.scrollWidth > bubble.clientWidth,
      };
    }),
  );
}

/** Where the person's messages sit in the chat's column: 0s when at its right edge, full row. */
function userPlaces(scope: Locator) {
  return scope.locator("[data-user-message]").evaluateAll((rows) =>
    rows.map((row) => {
      const column = row.closest(".max-w-chat")?.getBoundingClientRect();
      const bubble = row.querySelector("article")?.getBoundingClientRect();
      const box = row.getBoundingClientRect();
      return column && bubble
        ? {
            right: Math.round(column.right - bubble.right),
            left: Math.round(box.left - column.left),
            width: Math.round(box.width - column.width),
          }
        : null;
    }),
  );
}

test("a bot's replies come in groups under its name, its character at each group's foot", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const gate = await holdFrames(page);
  const seeded = await seedSupervisorWorkspaces("ws://127.0.0.1:7429/ws", {
    delegate: false,
    work: true,
  });
  try {
    await signedIn(page, undefined, undefined, { supervisorLanding: true });
    await page.goto("/");
    const start = page.getByTestId("supervisor-page");
    await expect(start).toBeVisible();
    await chooseProvider(start);
    const bots = page.getByRole("navigation", { name: "Primary" }).getByRole("region", {
      name: "Bots",
    });
    const composer = start.getByRole("textbox", { name: "Message Codex", exact: true });
    const send = async (text: string) => {
      await composer.fill(text);
      await start.getByRole("button", { name: "Send message", exact: true }).click();
    };
    const log = start.getByRole("log", { name: "Chat timeline" });
    const groups = start.locator("[data-bot-group]");
    const latest = groups.last();
    const character = latest.locator("[data-acting] .supervisor-character");
    const gutterParts = page.locator("[data-bot-group], [data-bot-group-name], [data-bot-gutter]");

    // The Supervisor's own chat keeps the spinner, with no name line or gutter.
    gate.match = (frame) => frame.includes('"kind":"assistant"');
    await send("Say hello");
    await expect(start.locator("[data-live-line]")).toBeVisible();
    await expect(page.locator("[data-group-character]")).toHaveCount(0);
    gate.release();
    await expect(start.getByText("Hello from Codex").last()).toBeVisible();
    await expect(gutterParts).toHaveCount(0);
    // Where the person's message sits there: the bot's chat keeps it.
    const supervisorPlace = (await userPlaces(log))[0];
    expect(supervisorPlace).toEqual({ right: 0, left: 0, width: 0 });
    // Its rows keep today's room, and its bubbles today's width, however short the message.
    for (const bubble of await bubbles(log)) expect(bubble.width).toBeCloseTo(bubble.max, 1);
    for (const gap of (await spacing(start)).rows) expect(gap).toBe(16.25);

    // A workspace chat at work keeps it too.
    const sidebar = page.getByRole("navigation", { name: "Primary" });
    await sidebar.locator(`[data-agent-id="${seeded.ui}"]`).click();
    const pane = page.locator("[data-pane-id]").filter({ has: page.locator("[data-live-line]") });
    await expect(pane.locator("[data-live-line]").first()).toBeVisible({ timeout: 20000 });
    await expect(gutterParts).toHaveCount(0);
    for (const gap of (await spacing(pane.first())).rows) expect(gap).toBe(16.25);
    await expect(page.locator("[data-group-character]")).toHaveCount(0);

    // A bot of its own, with the look it was made with.
    const name = `Lookout ${String(Date.now()).slice(-5)}`;
    await page.getByRole("button", { name: "New bot", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "New bot" });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await dialog
      .getByRole("radiogroup", { name: "Body" })
      .getByRole("radio", { name: "Bear" })
      .check({ force: true });
    await dialog
      .getByRole("radiogroup", { name: "Color" })
      .getByRole("radio", { name: "Blue" })
      .check({ force: true });
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await chooseProvider(start);
    await watchCharacter(page);

    // A turn that runs a command and asks first: Attentive on send, Working on the step, Needs
    // input while it waits, then Success; then it stays, standing still, beside "Worked for".
    gate.match = (frame) => frame.includes('"kind":"tool"');
    await send("Please approve the test command");
    await expect(groups).toHaveCount(1);
    await expect(character).toHaveAttribute("data-state", "attentive");
    await expect(character).toHaveAttribute("data-body-shape", "bear");
    await expect(character).toHaveAttribute("data-palette", "blue");
    // The bot's name above the group, alone on its line.
    await expect(latest.locator("[data-bot-group-name]")).toHaveText(name);
    // The live line's words and time in the group's column, with no spinner of their own,
    // level with the character in the gutter.
    const live = latest.locator("[data-live-line]");
    await expect(live).toBeVisible();
    await expect(live).toContainText(/…/);
    const [box, words] = [
      await character.boundingBox(),
      await live.locator(".agent-shimmer").boundingBox(),
    ];
    // 28px, square.
    expect(box?.width).toBe(28);
    expect(box?.height).toBe(28);
    expect(words && box && words.x).toBeGreaterThan((box?.x ?? 0) + 28);
    expect(
      words && box && Math.abs(words.y + words.height / 2 - (box.y + box.height / 2)),
    ).toBeLessThanOrEqual(2);
    gate.release((frame) => frame.includes('"kind":"tool"'));
    await expect(character).toHaveAttribute("data-state", "working");
    await expect(live).toContainText("Running");
    gate.release();
    await expect(character).toHaveAttribute("data-state", "needsInput");
    await expect(live).toContainText("Waiting for your approval");
    await start
      .locator("[data-pending-input]")
      .getByRole("button", { name: "Allow once", exact: true })
      .click();
    await expect(start.getByText("All checks passed.")).toBeVisible({ timeout: 20000 });
    await expect(latest.locator('[data-group-character="still"]')).toHaveCount(1, {
      timeout: 10000,
    });
    await expect(latest.getByText(/^Worked for/)).toBeVisible();
    // (between the approval and the reply it may think a moment)
    const turn = await statesSeen(page);
    expect(turn.slice(0, 4)).toEqual(["gone", "attentive", "working", "needsInput"]);
    expect(turn.slice(-2)).toEqual(["success", "still"]);
    // After Success it stays, still: no blink, gaze or body motion.
    expect(await standsStill(latest.locator("[data-bot-gutter]"))).toBe(true);

    // More groups: one per message, each under the bot's name, with one character at its foot.
    for (const [i, text] of ["long-reply one", "long-reply two"].entries()) {
      await send(text);
      await expect(groups).toHaveCount(i + 2);
      await expect(latest.getByText("All ten steps pass.")).toBeVisible();
      await expect(latest.locator('[data-group-character="still"]')).toHaveCount(1, {
        timeout: 10000,
      });
    }
    await expect(groups).toHaveCount(3);
    const settled = await groupsOf(start);
    for (const [i, group] of settled.entries()) {
      expect(group.names, `group ${i}`).toEqual([name]);
      expect(group.characters, `group ${i}`).toBe(1);
      expect(group.still, `group ${i}`).toBe("still");
      // 28px, at the group's foot, level with its last line ("Worked for" and the copy row);
      // the content clears the gutter.
      expect(group.mark?.width, `group ${i}`).toBe(28);
      expect(group.mark?.height, `group ${i}`).toBe(28);
      expect(
        Math.abs((group.mark?.bottom ?? 0) - (group.content?.bottom ?? 0)),
        `group ${i}`,
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs((group.mark?.bottom ?? 0) - (group.last?.bottom ?? 0)),
        `group ${i}`,
      ).toBeLessThanOrEqual(1);
      // Indented by the character's width and the usual gap.
      expect(group.gap, `group ${i}`).toBeGreaterThan(0);
      expect(group.content?.left, `group ${i}`).toBeCloseTo((group.mark?.x ?? 0) + 28 + group.gap);
    }
    // The older groups' characters stand still.
    for (const i of [0, 1])
      expect(await standsStill(groups.nth(i).locator("[data-bot-gutter]"))).toBe(true);
    // The person's messages keep their place: at the column's right, on full rows.
    for (const place of await userPlaces(log)) expect(place).toEqual(supervisorPlace);

    // Taller than its window, so anything that changed height under the reply would move it.
    expect(await log.evaluate((el) => el.scrollHeight > el.clientHeight + 200)).toBe(true);
    // A reply that streams in: the character keeps to the group's foot and the chat to its own.
    await forgetStates(page);
    gate.match = (frame) => frame.includes('"text":"Hello from "');
    await send("Say hello");
    await expect(groups).toHaveCount(4);
    await expect(live).toBeVisible();
    // The group before it rests now; only the latest acts.
    await expect(groups.nth(2).locator('[data-group-character="still"]')).toHaveCount(1);
    gate.release((frame) => frame.includes('"text":"Hello from "'));
    await expect(latest.getByText(/^Hello from\s*$/)).toBeVisible();
    await expect(character).toHaveAttribute("data-state", "working");
    await expect
      .poll(() => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
      .toBeLessThanOrEqual(2);
    // Every frame from here to the end of the turn: where the reply and the character sit.
    const frames = page.evaluate(async () => {
      const w = window as Watched & { sampling?: boolean };
      const samples: {
        top: number;
        phase: string;
        mark: { top: number; bottom: number; width: number; height: number } | null;
        foot: number;
        fromBottom: number;
        logFoot: number;
      }[] = [];
      const end = performance.now() + 5000;
      while (performance.now() < end) {
        const page = document.querySelector('[data-testid="supervisor-page"]');
        const reply = [...(page?.querySelectorAll('[role="log"] p') ?? [])]
          .filter((p) => p.textContent?.startsWith("Hello from"))
          .at(-1);
        const groups = page?.querySelectorAll("[data-bot-group]") ?? [];
        const group = groups[groups.length - 1];
        const mark = group?.querySelector("[data-bot-gutter] > *")?.getBoundingClientRect();
        const log = page?.querySelector('[role="log"]');
        samples.push({
          top: reply?.getBoundingClientRect().top ?? NaN,
          phase: w.latestCharacter?.() ?? "?",
          mark: mark
            ? { top: mark.top, bottom: mark.bottom, width: mark.width, height: mark.height }
            : null,
          foot:
            group?.querySelector("[data-bot-group-content]")?.getBoundingClientRect().bottom ?? NaN,
          fromBottom: log ? log.scrollHeight - log.scrollTop - log.clientHeight : NaN,
          logFoot: log?.getBoundingClientRect().bottom ?? NaN,
        });
        w.sampling = true;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      return samples;
    });
    // Only once the page is sampling: released any sooner, the end of the turn can reach the page
    // before the first sample, which would then miss what Success changed.
    await page.waitForFunction(() => (window as Window & { sampling?: boolean }).sampling);
    gate.release();
    const samples = await frames;
    const changes = samples.flatMap((sample, i) => {
      const before = samples[i - 1];
      return before && before.phase !== sample.phase
        ? [
            {
              from: before.phase,
              to: sample.phase,
              moved: Math.round((sample.top - before.top) * 100) / 100,
              character:
                Math.round(((sample.mark?.top ?? 0) - (before.mark?.top ?? 0)) * 100) / 100,
            },
          ]
        : [];
    });
    test.info().annotations.push({ type: "moves", description: JSON.stringify(changes) });
    // Sampling began while the turn was still live; then Success, then it rests, still.
    expect(samples[0]?.phase).toMatch(/^(working|thinking)$/);
    const order = changes.map((c) => c.to).filter((to) => !/^(working|thinking)$/.test(to));
    expect(order).toEqual(["success", "still"]);
    for (const [i, sample] of samples.entries()) {
      // Never a frame without it, never another size, always at the group's foot, and the chat
      // at its own foot.
      expect(sample.mark, `frame ${i}`).not.toBeNull();
      expect(sample.mark?.width, `frame ${i}`).toBe(28);
      expect(sample.mark?.height, `frame ${i}`).toBe(28);
      expect(Math.abs((sample.mark?.bottom ?? 0) - sample.foot), `frame ${i}`).toBeLessThanOrEqual(
        1,
      );
      expect(sample.fromBottom, `frame ${i}`).toBeLessThanOrEqual(2);
    }
    // It holds its place against the chat's visible foot in every frame: the chat moving at the
    // turn's end (the copy row appears, the composer's hint goes, the live line's room closes)
    // moves what is above it, never the character.
    const place = (sample: (typeof samples)[number]) => (sample.mark?.bottom ?? 0) - sample.logFoot;
    for (const [i, sample] of samples.entries())
      expect(
        Math.abs(place(sample) - place(samples[0] ?? sample)),
        `frame ${i}`,
        // (within the frame the chat takes to follow its foot, as above)
      ).toBeLessThanOrEqual(2);
    // How the reply moves: its largest move in one frame, and in all.
    const steps = samples.slice(1).map((sample, i) => sample.top - (samples[i]?.top ?? 0));
    const jump = Math.max(...steps.map(Math.abs));
    const total = (samples.at(-1)?.top ?? 0) - (samples[0]?.top ?? 0);
    test.info().annotations.push({
      type: "turn end",
      description: JSON.stringify({ jump, total, steps: steps.filter((step) => step) }),
    });
    await expect(latest.getByText(/^Worked for/)).toBeVisible();
    expect(await standsStill(latest.locator("[data-bot-gutter]"))).toBe(true);

    // A failed turn: Error beside its failed line while that is the last thing in the chat.
    await send("Please fail this check");
    await expect(latest.getByText("Failed")).toBeVisible({ timeout: 20000 });
    await expect(character).toHaveAttribute("data-state", "error");
    const failedGroup = await groupsOf(start).then((all) => all.at(-1));
    expect(
      Math.abs((failedGroup?.mark?.bottom ?? 0) - (failedGroup?.last?.bottom ?? 0)),
    ).toBeLessThanOrEqual(1);

    // A stopped turn: no Success; its character rests, still, at the foot of what was sent.
    await forgetStates(page);
    await send("Review the build and hold for feedback");
    await expect(groups).toHaveCount(6);
    // The failed group rests once the next turn starts.
    await expect(groups.nth(4).locator('[data-group-character="still"]')).toHaveCount(1);
    await expect(character).toHaveAttribute("data-state", /working|attentive|thinking/);
    await expect(latest.getByText(/^Hello from\s*$/)).toBeVisible();
    await start.getByRole("button", { name: "Interrupt agent", exact: true }).click();
    await expect(latest.locator('[data-group-character="still"]')).toHaveCount(1, {
      timeout: 2000,
    });
    expect(await statesSeen(page)).not.toContain("success");
    expect((await statesSeen(page)).at(-1)).toBe("still");

    // A turn of tools only: its "Worked for" sits close under them.
    await send("primitive-tool-run");
    await expect(groups).toHaveCount(7);
    await expect(latest.getByText(/^Worked for/)).toBeVisible();
    await expect(latest.locator('[data-group-character="still"]')).toHaveCount(1, {
      timeout: 10000,
    });
    // Inside a group the rows sit closer than the groups and the person's messages do: the name
    // line 3.25px above, 9.75px between rows, 6.5px to the copy row or "Worked for"; 19.5px
    // between a group and a message.
    const room = await spacing(start);
    test.info().annotations.push({ type: "spacing", description: JSON.stringify(room) });
    for (const gap of room.rows) expect(gap).toBe(19.5);
    for (const gap of room.name) expect(gap).toBe(3.25);
    for (const gap of room.items) expect(gap).toBe(9.75);
    for (const gap of [...room.copy, ...room.workedFor]) expect(gap).toBe(6.5);
    expect(room.items.length).toBeGreaterThan(0);
    expect(room.workedFor.length).toBeGreaterThan(0);
    expect(Math.max(...room.name, ...room.items, ...room.copy, ...room.workedFor)).toBeLessThan(
      Math.min(...room.rows),
    );
    // The person's bubbles fit their text, at today's right edge: a short one is narrower than
    // the most a bubble takes; a long one, with a link that cannot break, takes exactly that,
    // wraps inside it and spills nothing.
    await send(`${LONG_MESSAGE} ${UNBROKEN}`);
    await expect(groups).toHaveCount(8);
    await expect(latest.locator('[data-group-character="still"]')).toHaveCount(1, {
      timeout: 10000,
    });
    const sizes = await bubbles(log);
    const short = sizes.find((bubble) => bubble.text === "Say hello");
    const long = sizes.at(-1);
    expect(short?.width).toBeLessThan((short?.max ?? 0) / 2);
    expect(long?.width).toBeCloseTo(long?.max ?? 0, 1);
    for (const bubble of sizes) {
      expect(bubble.right, bubble.text).toBe(0);
      expect(bubble.width, bubble.text).toBeLessThanOrEqual(bubble.max + 0.01);
      expect(bubble.spills, bubble.text).toBe(false);
    }

    // And the character stays level with each group's last line.
    for (const group of await groupsOf(start))
      expect(Math.abs((group.mark?.bottom ?? 0) - (group.last?.bottom ?? 0))).toBeLessThanOrEqual(
        1,
      );

    // A rename shows in every group's name line.
    const renamed = `${name} Two`;
    await page
      .locator("[data-bot-title]")
      .getByRole("button", { name: `${name} settings` })
      .click();
    const settings = page.getByRole("dialog", { name });
    await settings.getByRole("textbox", { name: "Name", exact: true }).fill(renamed);
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(settings).toHaveCount(0);
    await expect(start.locator("[data-bot-group-name]")).toHaveText(Array(8).fill(renamed));

    // A narrow chat: the gutter stays, the content wraps, nothing scrolls sideways.
    await page.setViewportSize({ width: 700, height: 850 });
    await expect
      .poll(() => log.evaluate((el) => el.scrollWidth - el.clientWidth))
      .toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    for (const group of await groupsOf(start)) {
      expect(group.mark?.width).toBe(28);
      expect(group.content?.left).toBeCloseTo((group.mark?.x ?? 0) + 28 + group.gap);
    }

    // Clean up: the shared daemon keeps at most 16 bots.
    const id = await bots
      .getByRole("button", { name: renamed, exact: true })
      .getAttribute("data-bot-id");
    await page.locator(`[data-bot-row="${id}"]`).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("dialog", { name: `Delete “${renamed}”?` })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
  } finally {
    await seeded();
  }
});
