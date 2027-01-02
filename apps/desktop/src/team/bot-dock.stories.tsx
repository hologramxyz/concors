import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, waitFor, within } from "storybook/test";
import type { DaemonConnection } from "@concors/daemon-client";
import { PERSONAL_BOTS_CAPABILITY } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { primitive } from "@/design-system/tokens";
import { ShortcutProvider } from "@/shortcuts/provider";
import { BotDock } from "./bot-dock";
import { markAppearance, type ExternalProvider } from "./external-provider";
import { TeamContext } from "./state";
import { ids, storyTeam } from "./story-fixtures";

const meta: Meta = { title: "Team/Bot dock", parameters: { layout: "fullscreen" } };
export default meta;

const openBot = fn();
const createPrivate = fn();

const names = ["Scout", "Writer", "Editor", "Reviewer", "Indexer"];

// `row` is the width of the phone's header row the dock sits in.
function Example({
  compact = false,
  empty = false,
  bots: only = names,
  marks = {},
  row,
  single = false,
}: {
  single?: boolean;
  compact?: boolean;
  empty?: boolean;
  bots?: string[];
  /** Connected bots, by name: each wears its provider's mark in place of a character. */
  marks?: Record<string, ExternalProvider>;
  row?: number;
}) {
  const state = storyTeam();
  const view = state.data.data;
  const sample = view?.bots[0];
  if (!view || !sample || !state.home.data) throw new Error("Missing bot fixture");
  const bots = empty
    ? []
    : only.map((name) => ({
        ...sample,
        id: name,
        name,
        appearance: marks[name] ? markAppearance(marks[name]) : sample.appearance,
        canDm: name !== "Indexer",
      }));
  const rooms = bots.map(({ id, name }) => ({
    id: "dm-" + id,
    kind: "dm" as const,
    topic: "",
    description: "",
    visibility: "private" as const,
    name,
    people: [ids.you],
    bots: [id],
    lastAt: name === "Editor" ? "2026-12-20T15:35:00.000Z" : null,
  }));
  // The app's shortcuts, which the chats the panel renders out of sight use.
  return (
    <ShortcutProvider>
      <TeamContext.Provider
        value={{
          ...state,
          go: openBot,
          goSolo: createPrivate,
          home: { ...state.home, data: { ...state.home.data, personalSpaceId: null, models: [] } },
          data: { ...state.data, data: { ...view, bots, rooms } },
        }}
      >
        <CompactLayoutContext.Provider value={compact}>
          <div
            className="relative flex h-dvh justify-end bg-canvas p-ds-2"
            style={row ? { width: row } : undefined}
          >
            <BotDock machine="local" workspace={null} canEdit onStartChat={fn()} single={single} />
          </div>
        </CompactLayoutContext.Provider>
      </TeamContext.Provider>
    </ShortcutProvider>
  );
}

// The launcher keeps the touch size (40 on the phone) across, whatever it holds: its height on the
// phone, where several faces run in a row, and its width on the desktop, where they make a rail
// that grows upward. Several faces each sit in a solid circle, each face about 75% of its circle,
// and "+N" is one more circle the same size at the end, all inside the launcher. In the rail the
// circles stand a spacing step apart, so no face is covered; in the phone's row each overlaps the
// one before it by about a third, ringed in the pill's colour where it lies over it.
async function expectFits(launcher: HTMLElement, across: number) {
  const outer = launcher.getBoundingClientRect();
  const rail =
    getComputedStyle(
      launcher.querySelector("[data-bot-avatar]")?.parentElement?.parentElement ?? launcher,
    ).flexDirection === "column";
  await expect(rail ? outer.width : outer.height).toBeCloseTo(across, 0);
  const faces = [...launcher.querySelectorAll("[data-bot-avatar]")];
  const count = launcher.querySelector<HTMLElement>("[data-bot-count]");
  const circles = [
    ...faces.map((face) => face.parentElement as HTMLElement),
    ...(count ? [count] : []),
  ];
  // The circle itself, inside its border.
  const inner = (circle: HTMLElement) => {
    const box = circle.getBoundingClientRect();
    return new DOMRect(
      box.x + circle.clientLeft,
      box.y + circle.clientTop,
      circle.clientWidth,
      circle.clientHeight,
    );
  };
  const boxes = circles.map(inner);
  const stack = faces[0]?.parentElement?.parentElement?.getBoundingClientRect();
  for (const [index, box] of boxes.entries()) {
    await expect(box.left).toBeGreaterThanOrEqual(outer.left);
    await expect(box.right).toBeLessThanOrEqual(outer.right);
    await expect(box.top).toBeGreaterThanOrEqual(outer.top);
    await expect(box.bottom).toBeLessThanOrEqual(outer.bottom);
    const next = boxes[index + 1];
    if (next && circles.length > 1) {
      await expect(next.width).toBeCloseTo(box.width, 0);
      await expect(rail ? next.top - box.bottom : box.right - next.left).toBeCloseTo(
        rail ? 4 : 8,
        0,
      );
    }
  }
  if (count) {
    await expect(parseFloat(getComputedStyle(count).borderRadius)).toBeGreaterThanOrEqual(
      count.getBoundingClientRect().width / 2,
    );
  }
  if (!stack) throw new Error("No faces to measure");
  // Unread and needs-you are only ever the dot: the launcher writes no text of its own.
  await expect(launcher.textContent?.trim()).toBe("");
  if (circles.length > 1) {
    for (const [index, circle] of circles.entries()) {
      const style = getComputedStyle(circle);
      await expect(style.backgroundColor).toMatch(/^rgb\(/);
      await expect(style.maskImage).toBe("none");
      // In the row the circle on top hides what it covers, with a ring in the pill's colour on the
      // side it does; the rail's circles touch nothing, so they have no ring.
      if (index && !rail) await expect(style.borderLeftColor).not.toBe("rgba(0, 0, 0, 0)");
      else
        await expect(rail ? style.borderTopColor : style.borderLeftColor).toBe("rgba(0, 0, 0, 0)");
      await expect(rail ? style.borderBottomColor : style.borderRightColor).toBe(
        "rgba(0, 0, 0, 0)",
      );
    }
  }
  if (circles.length > 1)
    for (const face of faces) {
      const circle = inner(face.parentElement as HTMLElement);
      await expect(face.getBoundingClientRect().width / circle.width).toBeCloseTo(0.75, 1);
    }
  await expect(stack.left).toBeGreaterThanOrEqual(outer.left);
}

const countOf = (launcher: HTMLElement) =>
  launcher.querySelector("[data-bot-count]")?.getAttribute("data-bot-count") ?? null;

// The dot is IconBadge's 6px, centred on the launcher's rounded end where it crosses 45 degrees,
// with no ring: the launcher's own glass shows up to it, so it has no halo in any state.
// `border` is the phone glass's 1px border, drawn by mobile.css, which stories do not load.
async function expectDot(launcher: HTMLElement, border = 0) {
  const dot = launcher.querySelector<HTMLElement>('[title="Unread"], [title="Needs you"]');
  if (!dot) throw new Error("No dot");
  const box = dot.getBoundingClientRect();
  await expect(box.width).toBeCloseTo(6, 0);
  await expect(box.height).toBeCloseTo(6, 0);
  const outer = launcher.getBoundingClientRect();
  // A circle's, a pill's or a rail's rounded end.
  const radius = Math.min(outer.height, outer.width) / 2;
  const off = Math.hypot(
    box.left + box.width / 2 - border - (outer.right - radius),
    box.top + box.height / 2 + border - (outer.top + radius),
  );
  // Within a third of a spacing step (3.25px here): the nearest the steps come.
  await expect(Math.abs(off - radius)).toBeLessThan(1.25);
  await expect(getComputedStyle(dot).boxShadow).toBe("none");
}

export const Directory: StoryObj = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    // One launcher made of a stack of three faces, the unread one first, and "+1".
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    await expect(launcher).toHaveAccessibleName("Bots: Editor, Scout, Writer and 1 more");
    await expect(launcher).toHaveAccessibleDescription("Editor has unread messages");
    await expect(canvas.queryByRole("button", { name: /^Open chat with/ })).toBeNull();
    const faces = launcher.querySelectorAll("[data-bot-character]");
    await expect([...faces].map((face) => face.getAttribute("data-bot-character"))).toEqual([
      "Editor",
      "Scout",
      "Writer",
    ]);
    await expect(countOf(launcher)).toBe("+1");
    await expectFits(launcher, 44);
    await expectDot(launcher);
    await userEvent.click(launcher);
    await waitFor(() => expect(canvas.getByText("Bots", { exact: true })).toBeVisible());
    await expect(canvas.queryByText("Indexer")).toBeNull();
    const search = canvas.getByRole("searchbox", { name: "Search bots" });
    await userEvent.type(search, "edit");
    await expect(canvas.getByRole("button", { name: "Editor" })).toHaveAccessibleDescription(
      "Unread",
    );
    // In the list (its chat is there out of sight, ready to open).
    await expect(canvas.queryByRole("button", { name: "Writer" })).toBeNull();
    await userEvent.clear(search);
  },
};

export const OneBot: StoryObj = {
  render: () => <Example bots={["Editor"]} />,
  play: async ({ canvas }) => {
    // One bot keeps the round launcher, its face filling it, with the same dot.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    await expect(launcher).toHaveAccessibleName("Bots: Editor");
    await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(1);
    const box = launcher.getBoundingClientRect();
    await expect(box.width).toBeCloseTo(box.height, 0);
    await expectFits(launcher, 44);
    await expectDot(launcher);
  },
};

// The launcher and what it opens are one surface: the panel or the chat takes the launcher's
// corner and the launcher hides. It grows on `base` and the move curve, or with reduced motion
// only fades, at `fast`.
async function expectSurface(surface: Element, corner: DOMRect, reduced = false) {
  const box = surface.getBoundingClientRect();
  await expect(box.right).toBeCloseTo(corner.right, 0);
  await expect(box.bottom).toBeCloseTo(corner.bottom, 0);
  const effects = (element: Element | null) =>
    (element?.getAnimations() ?? []).map((animation) => animation.effect as KeyframeEffect);
  const fade = effects(surface).find((effect) => "opacity" in (effect.getKeyframes()[0] ?? {}));
  const shell = document.querySelector('[data-bot-dock] > [aria-hidden="true"]');
  if (reduced) {
    // A plain quick fade: no shell.
    await expect(shell).toBeNull();
    await expect(fade?.getTiming().duration).toBe(parseFloat(primitive.motion.duration.quick));
    return;
  }
  // The surface itself opens out of the launcher's shape at their shared corner, its corners from
  // the launcher's to its own; the only copy left is the launcher's, its faces fading over it.
  const copy = shell?.getBoundingClientRect();
  await expect(copy?.width).toBeCloseTo(corner.width, 0);
  await expect(copy?.height).toBeCloseTo(corner.height, 0);
  await expect(effects(shell).some((effect) => "opacity" in (effect.getKeyframes()[0] ?? {}))).toBe(
    true,
  );
  const clip = effects(surface).find((effect) => "clipPath" in (effect.getKeyframes()[0] ?? {}));
  const [from, to] = (clip?.getKeyframes() ?? []).map((frame) =>
    (String(frame["clipPath"]).match(/-?[\d.]+/g) ?? []).map(Number),
  );
  const [top, , , left, round] = from ?? [];
  await expect(top).toBeCloseTo(box.height - corner.height, 0);
  await expect(left).toBeCloseTo(box.width - corner.width, 0);
  await expect(round).toBeCloseTo(Math.min(corner.height, corner.width) / 2, 0);
  // Down to nothing clipped but its own corners (an inset of all zeros reads as one).
  await expect(to).toEqual([0, parseFloat(getComputedStyle(surface).borderTopLeftRadius)]);
  // On the row's timeline: `slow`, on the move curve.
  const slow = parseFloat(primitive.motion.duration.slow);
  await expect(clip?.getTiming().duration).toBe(slow);
  await expect(clip?.getTiming().easing).toBe(primitive.motion.easing.move);
  // Its content is there from the first frame, fading in and growing with it, never an empty box.
  const content = effects(surface.firstElementChild);
  const appear = content.find((effect) => "opacity" in (effect.getKeyframes()[0] ?? {}));
  const grow = content.find((effect) => "transform" in (effect.getKeyframes()[0] ?? {}));
  await expect(appear?.getTiming().duration).toBe(slow);
  await expect(appear?.getTiming().delay ?? 0).toBe(0);
  await expect(grow?.getTiming().duration).toBe(slow);
  await expect(grow?.getTiming().easing).toBe(primitive.motion.easing.move);
}

/** Every morph and fade in the dock has finished. */
const settled = () =>
  waitFor(() =>
    expect(
      document.querySelector("[data-bot-dock]")?.getAnimations({ subtree: true }) ?? [],
    ).toHaveLength(0),
  );

const reduceMotion = () => {
  const real = window.matchMedia;
  window.matchMedia = (query: string) =>
    query.includes("prefers-reduced-motion")
      ? ({
          matches: true,
          media: query,
          onchange: null,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
          dispatchEvent: () => false,
        } as MediaQueryList)
      : real.call(window, query);
  return () => {
    window.matchMedia = real;
  };
};

// The reduced-motion fade can finish before Storybook returns from a click.
// Hold the first frame while checking the actual timings, then let it finish.
async function checkOpening(launcher: HTMLElement, click: () => Promise<void>, reduced = false) {
  const dock = launcher.closest<HTMLElement>("[data-bot-dock]");
  if (!dock) throw new Error("No dock");
  const corner = launcher.getBoundingClientRect();
  const held: Animation[] = [];
  const observer = new MutationObserver(() => {
    if (!dock.querySelector("input[type=search]")) return;
    observer.disconnect();
    for (const animation of dock.getAnimations({ subtree: true })) {
      if (animation instanceof CSSTransition || animation instanceof CSSAnimation) continue;
      animation.pause();
      held.push(animation);
    }
  });
  observer.observe(dock, { childList: true, subtree: true });
  try {
    await click();
    const search = await within(dock).findByRole("searchbox", { name: "Search bots" });
    const panel = search.closest('[style*="width"]');
    if (!panel) throw new Error("No panel");
    await expectSurface(panel, corner, reduced);
    return search;
  } finally {
    observer.disconnect();
    for (const animation of held) animation.play();
  }
}

export const Morph: StoryObj = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    const search = await checkOpening(launcher, () => userEvent.click(launcher));
    await expect(canvas.queryByRole("button", { name: /^Bots(: |$)/ })).toBeNull();
    await waitFor(() => expect(search).toHaveFocus());
    // Esc shrinks it back into the launcher, which takes focus back.
    await userEvent.keyboard("{Escape}");
    const back = await canvas.findByRole("button", { name: /^Bots(: |$)/ });
    await waitFor(() => expect(back).toHaveFocus());
    // So does its close button, and the shrinking copy is gone once it reaches the launcher.
    await userEvent.click(back);
    await userEvent.click(await canvas.findByRole("button", { name: "Close bot chats" }));
    await waitFor(() => expect(canvas.getByRole("button", { name: /^Bots(: |$)/ })).toHaveFocus());
    await waitFor(() =>
      expect(document.querySelector('[data-bot-dock] > [aria-hidden="true"]')).toBeNull(),
    );
  },
};

export const MorphReducedMotion: StoryObj = {
  render: () => <Example />,
  beforeEach: reduceMotion,
  play: async ({ canvas, userEvent }) => {
    // Reduced motion: no shape, only a fade at `quick`, both ways.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    const search = await checkOpening(launcher, () => userEvent.click(launcher), true);
    await waitFor(() => expect(search).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.getByRole("button", { name: /^Bots(: |$)/ })).toHaveFocus());
  },
};

export const TwoBots: StoryObj = {
  render: () => <Example bots={["Scout", "Writer"]} />,
  play: async ({ canvas }) => {
    // Two bots make a pill of both faces.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(2);
    await expect(launcher).toHaveAccessibleName("Bots: Scout and Writer");
    await expect(countOf(launcher)).toBeNull();
    await expectFits(launcher, 44);
  },
};

const connected = { "Grok Bot": "grok-bot", Devin: "devin" } as const;

export const ConnectedBots: StoryObj = {
  render: () => <Example bots={["Grok Bot", "Devin"]} marks={connected} />,
  play: async ({ canvas }) => {
    // A mark is drawn on the stack's circle, with no disc of its own to leave a ring inside it.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    const marks = [...launcher.querySelectorAll("[data-provider-mark]")];
    await expect(marks).toHaveLength(2);
    for (const mark of marks)
      await expect(getComputedStyle(mark).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    await expectFits(launcher, 44);
  },
};

export const ConnectedBotBesideCharacter: StoryObj = {
  render: () => <Example bots={["Scout", "Devin"]} marks={connected} />,
};

export const ManyBots: StoryObj = {
  render: () => (
    <Example bots={Array.from({ length: 14 }, (_, index) => "Bot " + String(index + 1))} />
  ),
  play: async ({ canvas }) => {
    // However many bots, three faces and a count of the rest.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(3);
    await expect(launcher).toHaveAccessibleName("Bots: Bot 1, Bot 2, Bot 3 and 11 more");
    await expect(countOf(launcher)).toBe("+11");
    await expectFits(launcher, 44);
  },
};

// Where the launcher has no room to grow (the strip under a folded phone's clock), it is the same
// round button for one bot and for many.
const singlePlay: StoryObj["play"] = async ({ canvas }) => {
  const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
  await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(0);
  await expect(launcher.querySelector("[data-bot-launcher-mark]")).not.toBeNull();
  await expect(countOf(launcher)).toBeNull();
  const box = launcher.getBoundingClientRect();
  await expect(box.width).toBe(40);
  await expect(box.height).toBe(40);
};

export const SingleOneBot: StoryObj = {
  render: () => <Example compact single bots={["Editor"]} />,
  play: async (context) => {
    await singlePlay(context);
    await expect(context.canvas.getByRole("button", { name: /^Bots/ })).toHaveAccessibleName(
      "Bots: Editor",
    );
  },
};

export const SingleManyBots: StoryObj = {
  render: () => (
    <Example
      compact
      single
      bots={Array.from({ length: 14 }, (_, index) => "Bot " + String(index + 1))}
    />
  ),
  play: async (context) => {
    await singlePlay(context);
    await expect(context.canvas.getByRole("button", { name: /^Bots/ })).toHaveAccessibleName(
      "Bots: Bot 1, Bot 2, Bot 3 and 11 more",
    );
  },
};

export const FirstBot: StoryObj = {
  render: () => <Example empty />,
  play: async ({ canvas, userEvent }) => {
    // Until the first bot exists the launcher wears the bundled mark and says what it is for.
    const launcher = canvas.getByRole("button", { name: "New bot" });
    await expect(launcher.querySelector("[data-bot-avatar]")).toBeNull();
    await expect(launcher.querySelector("[data-bot-launcher-mark]")).not.toBeNull();
    await expect(launcher).toHaveTextContent("New bot");
    // It has no list to open yet: it opens Add a bot itself.
    await userEvent.click(launcher);
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Add a bot" })).toBeVisible(), {
      timeout: 5000,
    });
    await expect(canvas.queryByText("No bots yet")).toBeNull();
    await expect(createPrivate).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
    await waitFor(() => expect(canvas.getByRole("button", { name: "New bot" })).toBeVisible());
  },
};

export const Compact: StoryObj = {
  // A 430pt iPhone's header row, wide enough for three faces.
  render: () => <Example compact row={406} />,
  play: async ({ canvas, userEvent }) => {
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(3);
    await expect(countOf(launcher)).toBe("+1");
    await expectFits(launcher, 40);
    await expectDot(launcher, 1);
    await userEvent.click(launcher);
    // A phone on its side keeps a strip of its own down one edge: Close stays out from under it.
    document.documentElement.style.setProperty("--mobile-safe-right", "84px");
    const directory = within(await screen.findByRole("dialog", { name: "Bots" }));
    const close = directory.getByRole("button", { name: "Close bot chats" });
    // Once it has finished growing into place.
    await waitFor(() =>
      expect(close.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth - 84),
    );
    document.documentElement.style.removeProperty("--mobile-safe-right");
    await userEvent.click(directory.getByRole("button", { name: "Scout" }));
    await expect(openBot).toHaveBeenCalledWith("room", "dm-Scout");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
  },
};

export const CompactNarrow: StoryObj = {
  // An iPhone mini's or SE's header row: two faces and the count, so the
  // project switcher keeps room.
  render: () => <Example compact row={351} />,
  play: async ({ canvas }) => {
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    const faces = launcher.querySelectorAll("[data-bot-character]");
    await expect([...faces].map((face) => face.getAttribute("data-bot-character"))).toEqual([
      "Editor",
      "Scout",
    ]);
    await expect(launcher).toHaveAccessibleName("Bots: Editor, Scout and 2 more");
    await expect(countOf(launcher)).toBe("+2");
    await expectFits(launcher, 40);
    await expectDot(launcher, 1);
    await expect(launcher.getBoundingClientRect().width).toBeGreaterThan(40);
  },
};

export const CompactNarrowTwoBots: StoryObj = {
  render: () => <Example compact row={351} bots={["Scout", "Editor"]} />,
  play: async ({ canvas }) => {
    // Two bots on a narrow phone: both faces, no count.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    await expect(launcher.querySelectorAll("[data-bot-character]")).toHaveLength(2);
    await expectFits(launcher, 40);
  },
};

export const CompactOneBot: StoryObj = {
  render: () => <Example compact bots={["Scout"]} />,
  play: async ({ canvas }) => {
    // On the phone one bot keeps the 40 circle.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    const box = launcher.getBoundingClientRect();
    await expect(box.width).toBeCloseTo(box.height, 0);
    await expectFits(launcher, 40);
  },
};

export const LocalOnly: StoryObj = {
  render: () => {
    const state = storyTeam();
    const connection = {
      state: { status: "ready", daemon: { capabilities: [PERSONAL_BOTS_CAPABILITY] } },
    } as unknown as DaemonConnection;
    return (
      <TeamContext.Provider
        value={{
          ...state,
          user: null,
          team: undefined,
          activeTeam: undefined,
          personal: { ...state.personal, available: true },
          goSolo: createPrivate,
        }}
      >
        <TerminalConnectionContext.Provider value={connection}>
          <div className="relative h-dvh bg-canvas">
            <BotDock machine="local" workspace={null} canEdit onStartChat={fn()} />
          </div>
        </TerminalConnectionContext.Provider>
      </TeamContext.Provider>
    );
  },
  play: async ({ canvas, userEvent }) => {
    createPrivate.mockClear();
    await userEvent.click(canvas.getByRole("button", { name: "New bot" }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Add a bot" })).toBeVisible(), {
      timeout: 5000,
    });
    await expect(createPrivate).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: 5000 });
  },
};

export const SameName: StoryObj = {
  render: () => {
    const state = storyTeam();
    return (
      <TeamContext.Provider
        value={{
          ...state,
          solo: { id: "private", owner: ids.you, name: "Personal" },
          soloData: state.data,
        }}
      >
        <div className="relative h-dvh bg-canvas">
          <BotDock machine="local" workspace={null} canEdit onStartChat={fn()} />
        </div>
      </TeamContext.Provider>
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Bots(: |$)/ }));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "scout Personal" })).toBeVisible(),
    );
    await expect(canvas.getByRole("button", { name: "scout Northwind" })).toBeVisible();
    // Checked for contrast once the list has faded in.
    await settled();
  },
};

export const ConnectedBotsAroundCharacter: StoryObj = {
  render: () => <Example bots={["Grok Bot", "Scout", "Devin"]} marks={connected} />,
  play: async ({ canvas }) => {
    // Nothing lies over a face: each is whole inside its own circle.
    const launcher = canvas.getByRole("button", { name: /^Bots(: |$)/ });
    await expectFits(launcher, 44);
  },
};
