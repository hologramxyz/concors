import type { Meta, StoryObj } from "@storybook/react-vite";
import { ArrowUp } from "lucide-react";
import { useRef, useState } from "react";
import { expect, fireEvent, fn, waitFor } from "storybook/test";

import { cn } from "cn";
import { StopButton } from "@/agents/stop-button";
import { Button } from "@/components/ui/button";
import { ShortcutProvider } from "@/shortcuts/provider";
import { primitive } from "@/design-system/tokens";
import { contrastRatio } from "@/theme/color-math";
import { hex, type Rgb } from "./attention-colour";
import { BOT_PALETTES } from "./bot-palette";
import { TeamComposer } from "./composer";
import { sendArrow, sendVars } from "./send-colour";
import { TeamContext } from "./state";
import { storyTeam, view } from "./story-fixtures";

/**
 * Send and Stop in a bot's composer, on SendOrStop (agents/send-or-stop.tsx), which the agent
 * composer shares. While the bot works and there is nothing to send, Send turns into Stop in its own
 * place; with a draft Send is back there and Stop stands beside it.
 */
const meta: Meta = {
  title: "Team/Bot composer",
  decorators: [
    (Story) => (
      <ShortcutProvider>
        <Story />
      </ShortcutProvider>
    ),
  ],
};
export default meta;
type Story = StoryObj;

function Composer({
  docked = false,
  draft: first = "",
  tint,
}: {
  docked?: boolean;
  draft?: string;
  tint?: Rgb;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(first);
  const [working, setWorking] = useState(true);
  const [stops, setStops] = useState(0);
  const room = view.rooms.find((candidate) => candidate.bots.length) ?? view.rooms[0];
  if (!room) throw new Error("A conversation with a bot");
  return (
    <TeamContext.Provider value={storyTeam()}>
      {/* A floating chat at its narrowest, or a page's column. */}
      <div className={docked ? "w-[288px] bg-surface p-ds-4" : "w-[640px] bg-canvas p-ds-6"}>
        <TeamComposer
          teamId="team"
          threadId={null}
          input={input}
          mode="agent"
          docked={docked}
          tint={tint}
          room={room}
          view={view}
          user={null}
          local={{
            disabled: false,
            model: null,
            running: working,
            stop: working
              ? () => {
                  setStops((count) => count + 1);
                  setWorking(false);
                }
              : undefined,
          }}
          draft={draft}
          onDraft={setDraft}
          pending={false}
          onSend={() => {
            if (!draft.trim()) return;
            setDraft("");
            setWorking(true);
          }}
          placeholder="Message @scout"
        />
        <div className="mt-ds-4 flex gap-ds-2">
          <Button size="sm" variant="secondary" onClick={() => setWorking((now) => !now)}>
            {working ? "Finish" : "Work"}
          </Button>
          <output aria-label="Stops">{stops}</output>
        </div>
      </div>
    </TeamContext.Provider>
  );
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const parts = (root: HTMLElement) => {
  const find = (name: string) =>
    [...root.querySelectorAll<HTMLButtonElement>(`form button[aria-label="${name}"]`)].filter(
      (button) => !button.closest("[inert]"),
    );
  return {
    send: () => find("Send message"),
    stop: () => find("Stop response"),
    mic: () => find("Start dictation")[0]?.getBoundingClientRect().left ?? 0,
    field: root.querySelector("textarea") as HTMLTextAreaElement,
    stops: () => root.querySelector("output")?.textContent,
    settled: () =>
      waitFor(() => {
        expect(root.querySelector("form [inert]")).toBeNull();
        expect(root.querySelector("[data-stop-settling]")).toBeNull();
      }),
    press: (name: string) => {
      const button = [...root.querySelectorAll("button")].find((b) => b.textContent === name);
      if (!button) throw new Error(name);
      fireEvent.click(button);
    },
  };
};

/** Working with nothing to send: Stop alone, in Send's place and with its fill. */
export const WorkingEmptyDraft: Story = {
  render: () => <Composer />,
  play: async ({ canvasElement }) => {
    const { send, stop, press, settled } = parts(canvasElement);
    await settled();
    await expect(send()).toHaveLength(0);
    await expect(stop()).toHaveLength(1);
    await expect(stop()[0]?.dataset["variant"]).toBe("default");
    const box = stop()[0]?.getBoundingClientRect();
    await expect([box?.width, box?.height]).toEqual([28, 28]);
    // Painted to its edge, as the agent composer's is, and the Send that comes back too.
    const paint = (button: HTMLElement | undefined) =>
      button && getComputedStyle(button).backgroundClip;
    await expect(paint(stop()[0])).toBe("border-box");
    press("Finish");
    await settled();
    await expect(paint(send()[0])).toBe("border-box");
  },
};

/**
 * The square in Stop, in Send's place and beside it: 10 in the 28 button, 16 in a phone's 44, its
 * middle the button's.
 */
export const StopSquares: Story = {
  render: () => (
    <div className="grid gap-ds-4 bg-surface p-ds-6">
      {[28, 44].map((size) => (
        <div
          key={size}
          data-size={size}
          className={cn(
            "flex gap-ds-4",
            // What mobile.css gives a phone.
            size === 44 && "[--stop-square:16px] [&_button]:size-[44px]",
          )}
        >
          <StopButton place="send" label="Stop in place" onStop={fn()} />
          <StopButton place="beside" label="Stop beside" onStop={fn()} />
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const [button, square] of [
      [28, 10],
      [44, 16],
    ] as const) {
      const all = canvasElement.querySelectorAll(`[data-size="${button}"] button`);
      await expect(all).toHaveLength(2);
      for (const each of all) {
        const box = each.getBoundingClientRect();
        const mark = each.querySelector("[data-stop-square]")?.getBoundingClientRect();
        if (!mark) throw new Error("The square");
        await expect([box.width, mark.width, mark.height]).toEqual([button, square, square]);
        // A square with round corners, never a dot.
        const corner = getComputedStyle(each.querySelector("[data-stop-square]") as Element);
        await expect(corner.borderTopLeftRadius).toMatch(/30%|3px/);
        const edge = (button - square) / 2;
        await expect([mark.left - box.left, mark.top - box.top]).toEqual([edge, edge]);
      }
    }
  },
};

/** Hex, from a computed rgb() colour. */
const computedHex = (css: string) => {
  const [r = 0, g = 0, b = 0] = (css.match(/\d+/g) ?? []).map(Number);
  return hex([r, g, b]);
};

/** Send in every bot colour, with what its arrow measures against it; disabled it is grey as ever. */
export const SendInBotColours: Story = {
  render: () => (
    <div className="grid w-[640px] grid-cols-3 gap-ds-4 bg-surface p-ds-6">
      {BOT_PALETTES.map(({ id, label, rgb }) => (
        <div key={id} data-colour={id} className="flex items-center gap-ds-2 text-xs">
          {[false, true].map((disabled) => (
            <Button
              key={String(disabled)}
              size="icon"
              data-bot-send=""
              style={sendVars(rgb)}
              disabled={disabled}
              aria-label={`Send to ${label}${disabled ? ", nothing typed" : ""}`}
            >
              <ArrowUp className="size-ds-icon-md" />
            </Button>
          ))}
          <span className="text-fg-secondary">
            {label} {sendArrow(rgb) === primitive.color.ink ? "ink" : "white"}{" "}
            {contrastRatio(sendArrow(rgb), hex(rgb)).toFixed(2)}
          </span>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const { id, rgb } of BOT_PALETTES) {
      const [send, off] = canvasElement.querySelectorAll(`[data-colour="${id}"] button`);
      if (!send || !off) throw new Error(id);
      const { backgroundColor, color } = getComputedStyle(send);
      await expect(computedHex(backgroundColor)).toBe(hex(rgb));
      await expect(
        contrastRatio(computedHex(color), computedHex(backgroundColor)),
      ).toBeGreaterThanOrEqual(3);
      await expect(getComputedStyle(off).backgroundColor).not.toBe(backgroundColor);
    }
  },
};

/** In a bot's chat Send has the bot's colour, and the Stop that takes its place the primary fill. */
export const BotColourToStop: Story = {
  render: () => <Composer tint={[51, 106, 255]} draft="Is it done?" />,
  play: async ({ canvasElement }) => {
    const { send, stop, press, settled } = parts(canvasElement);
    const fill = (button: HTMLElement | undefined) =>
      button && computedHex(getComputedStyle(button).backgroundColor);
    press("Finish");
    await settled();
    await expect(fill(send()[0])).toBe("#336aff");
    send()[0]?.click();
    await waitFor(() => expect(stop()).toHaveLength(1));
    // The Send that fades out keeps the bot's colour, and Stop is the primary fill from the start.
    const primary = fill(stop()[0]);
    await expect(["#121212", "#ededed"]).toContain(primary);
    const leaving = canvasElement.querySelector<HTMLElement>("form [inert] button[type=submit]");
    if (leaving) await expect(fill(leaving)).toBe("#336aff");
    await settled();
    await expect(fill(stop()[0])).toBe(primary);
  },
};

/** Working with a draft: Send in its place, and the quieter Stop beside it. */
export const WorkingWithDraft: Story = {
  render: () => <Composer draft="And the changelog?" />,
  play: async ({ canvasElement }) => {
    const { send, stop } = parts(canvasElement);
    await expect(send()).toHaveLength(1);
    await expect(stop()).toHaveLength(1);
    await expect(stop()[0]?.dataset["variant"]).toBe("ghost");
    await expect(stop()[0]?.getBoundingClientRect().right).toBeLessThan(
      send()[0]?.getBoundingClientRect().left ?? 0,
    );
  },
};

/** The reply finishes: Stop fades back into Send where it stands, and the row holds still. */
export const Finishing: Story = {
  render: () => <Composer />,
  play: async ({ canvasElement }) => {
    const { send, stop, mic, press, settled } = parts(canvasElement);
    await settled();
    const place = stop()[0]?.getBoundingClientRect().left;
    const before = mic();
    press("Finish");
    // Both are there while one fades into the other, in one place, and nothing beside them moves.
    await expect(canvasElement.querySelectorAll("form [inert] button")).toHaveLength(1);
    while (canvasElement.querySelector("form [inert]")) {
      await expect(mic()).toBe(before);
      await expect(send()[0]?.getBoundingClientRect().left).toBe(place);
      await frame();
    }
    await expect(stop()).toHaveLength(0);
    await expect(send()[0]).toBeDisabled();
  },
};

/**
 * In a floating chat at its narrowest: typing brings Send back with Stop beside it, clearing turns
 * Send into Stop again, always on one line and inside the box.
 */
export const FloatingNarrow: Story = {
  render: () => <Composer docked />,
  play: async ({ canvasElement }) => {
    const { send, stop, field, mic, settled } = parts(canvasElement);
    await settled();
    const form = field.form as HTMLFormElement;
    const height = form.offsetHeight;
    const before = mic();
    fireEvent.change(field, { target: { value: "ok" } });
    await waitFor(() => expect(send()).toHaveLength(1));
    await settled();
    await expect(stop()).toHaveLength(1);
    await expect(form.offsetHeight).toBe(height);
    await expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
    fireEvent.change(field, { target: { value: "" } });
    await settled();
    await expect(send()).toHaveLength(0);
    await expect(stop()[0]?.dataset["variant"]).toBe("default");
    await waitFor(() => expect(mic()).toBe(before));
  },
};

/** The second press of a double press on Send does not stop the reply it asked for. */
export const DoublePress: Story = {
  render: () => <Composer draft="Is it done?" />,
  play: async ({ canvasElement }) => {
    const { send, stop, stops, field, press, settled } = parts(canvasElement);
    press("Finish");
    await settled();
    const button = send()[0];
    if (!button) throw new Error("Send");
    fireEvent.click(button);
    await waitFor(() => expect(stop()).toHaveLength(1));
    const early = stop()[0];
    if (!early) throw new Error("Stop");
    // While Send is still turning into Stop.
    fireEvent.click(early, { detail: 1 });
    await expect(stops()).toBe("0");
    await settled();
    // Later, but still the same double click.
    fireEvent.click(early, { detail: 2 });
    await expect(stops()).toBe("0");
    // Enter with nothing typed never stops it either.
    fireEvent.keyDown(field, { key: "Enter" });
    await expect(stops()).toBe("0");
    fireEvent.click(early, { detail: 1 });
    await expect(stops()).toBe("1");
  },
};

/** Typing before Send has finished turning into Stop: each goes back from where it was. */
export const Interrupted: Story = {
  render: () => <Composer draft="ok" />,
  play: async ({ canvasElement }) => {
    const { field } = parts(canvasElement);
    const shown = (name: string) => {
      const button = canvasElement.querySelector(
        `button[aria-label="${name}"][data-variant="default"]`,
      );
      return button?.closest("span.inline-flex[class*=opacity]") ?? null;
    };
    const opacity = (name: string) => {
      const box = shown(name);
      return box ? Number(getComputedStyle(box).opacity) : null;
    };
    fireEvent.change(field, { target: { value: "" } });
    await waitFor(() => expect(opacity("Send message")).toBeLessThan(0.9));
    const before = opacity("Send message") ?? 0;
    fireEvent.change(field, { target: { value: "o" } });
    await expect(Math.abs((opacity("Send message") ?? 0) - before)).toBeLessThan(0.35);
  },
};

/** Reduced motion: Send, Stop and the Stop beside Send swap at once, with no fade and no slide. */
export const ReducedMotion: Story = {
  render: () => <Composer />,
  beforeEach: () => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      const list = real(query);
      if (!query.includes("prefers-reduced-motion")) return list;
      return new Proxy(list, {
        get: (target, key) => {
          if (key === "matches") return true;
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === "function" ? (value.bind(target) as unknown) : value;
        },
      });
    };
    return () => {
      window.matchMedia = real;
    };
  },
  play: async ({ canvasElement }) => {
    const { send, stop, field, press } = parts(canvasElement);
    const still = async () => {
      await expect(canvasElement.querySelector("form [inert]")).toBeNull();
      const row = field.form?.querySelector("button[aria-label='Start dictation']")?.parentElement;
      const fades = (row?.getAnimations({ subtree: true }) ?? []).filter(
        (animation) =>
          animation instanceof CSSAnimation ||
          (animation instanceof CSSTransition && animation.transitionProperty === "opacity"),
      );
      await expect(fades).toHaveLength(0);
    };
    fireEvent.change(field, { target: { value: "ok" } });
    await expect([send().length, stop().length]).toEqual([1, 1]);
    await still();
    fireEvent.change(field, { target: { value: "" } });
    await expect([send().length, stop().length]).toEqual([0, 1]);
    await still();
    press("Finish");
    await expect([send().length, stop().length]).toEqual([1, 0]);
    await still();
  },
};

const QUESTION = "One sentence: what is a skeleton screen?";
/** Two lines in a floating chat, and in a page's column. */
const twoLines = (docked: boolean) => (docked ? QUESTION : Array(4).fill(QUESTION).join(" "));

/** The draft fits: no scrollbar while the field grows to it, nor after. */
const fits = async (root: HTMLElement, draft: string) => {
  const { field, press, settled } = parts(root);
  press("Finish");
  await settled();
  const width = field.clientWidth;
  // The test browser never shows native scrollbars, so ask the style as well as the width.
  await expect(getComputedStyle(field, "::-webkit-scrollbar").display).toBe("none");
  fireEvent.change(field, { target: { value: draft } });
  for (let left = 30; left > 0; left--) {
    await expect(field.offsetWidth - field.clientWidth).toBe(0);
    await expect(field.clientWidth).toBe(width);
    await expect(root.querySelector("[data-overlay-scrollbar]")).toBeNull();
    await frame();
  }
  await expect(field.offsetHeight).toBe(field.scrollHeight);
};

/** Longer than the field grows: it stops at 200 and scrolls, with the overlay thumb off the text. */
const overflows = async (root: HTMLElement, draft: string) => {
  const { field, press, settled } = parts(root);
  press("Finish");
  await settled();
  const width = field.clientWidth;
  fireEvent.change(field, { target: { value: (draft + "\n").repeat(12) } });
  await waitFor(() => expect(field.offsetHeight).toBe(200));
  await expect(field.scrollHeight).toBeGreaterThan(200);
  await expect(field.clientWidth).toBe(width);
  fireEvent.wheel(field);
  const thumb = await waitFor(() => {
    const bar = root.querySelector<HTMLElement>("[data-overlay-scrollbar][data-visible]");
    expect(bar?.hidden).toBe(false);
    return bar as HTMLElement;
  });
  await expect(thumb.getBoundingClientRect().left).toBeGreaterThanOrEqual(
    field.getBoundingClientRect().right,
  );
  const box = (field.form as HTMLFormElement).getBoundingClientRect();
  await expect(thumb.getBoundingClientRect().right).toBeLessThan(box.right);
};

export const TwoLineDraftFloating: Story = {
  render: () => <Composer docked />,
  play: ({ canvasElement }) => fits(canvasElement, twoLines(true)),
};
export const TwoLineDraft: Story = {
  render: () => <Composer />,
  play: ({ canvasElement }) => fits(canvasElement, twoLines(false)),
};
export const LongestDraftFloating: Story = {
  render: () => <Composer docked />,
  play: ({ canvasElement }) => overflows(canvasElement, twoLines(true)),
};
export const LongestDraft: Story = {
  render: () => <Composer />,
  play: ({ canvasElement }) => overflows(canvasElement, twoLines(false)),
};
