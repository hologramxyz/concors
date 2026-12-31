import type { Meta, StoryObj } from "@storybook/react-vite";
import { Fragment, useCallback, useState, type ReactNode } from "react";
import { Bookmark, Copy, Ellipsis, ThumbsUp } from "lucide-react";
import { expect, fireEvent, waitFor } from "storybook/test";

import { AgentMarkdown } from "@/agents/markdown";
import { Button } from "@/components/ui/button";
import { OwnMessage } from "@/components/ui/own-message";
import { BotAvatar } from "./avatars";
import {
  BotBubble,
  BubbleArticle,
  BubbleLive,
  BubbleParts,
  BubbleRow,
  BubbleToolbar,
  BubbleWorking,
  LiveBubble,
  TimeDivider,
} from "./bot-bubbles";
import { ownBubbleClass } from "./bubble-classes";
import { MessageCards } from "./cards";
import { replyParts } from "./reply-parts";
import { TeamContext } from "./state";
import { actions, ids, storyTeam, view } from "./story-fixtures";
import { THINKING, useSteadyFace, workingFace, type WorkingFace } from "./working-face";
import { workingLabel } from "./working-label";
import { WorkingStatus } from "./working-status";
import { gliding, observeFoot } from "./glide-end";
import { usePacedText } from "./paced-text";

const meta: Meta = { title: "Team/Bot conversation", parameters: { layout: "fullscreen" } };
export default meta;
type Story = StoryObj;

const bot = view.bots[0];
const avatar = (working = false) => (
  <BotAvatar name={bot?.name ?? "scout"} appearance={bot?.appearance} size={24} working={working} />
);
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** The 768 column of a bot conversation, on the conversation's surface. */
function Column({ children }: { children: ReactNode }) {
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div className="bg-canvas p-ds-6">
        <div role="log" aria-label="Messages" className="mx-auto w-full max-w-ds-reading pb-ds-4">
          {children}
        </div>
      </div>
    </TeamContext.Provider>
  );
}

/** A message's toolbar, as MessageActions fills it: quiet 24px icon buttons after the time. */
function Toolbar({ side, minutes }: { side: "bot" | "own"; minutes: number }) {
  return (
    <BubbleToolbar side={side} at={at(minutes)}>
      <div className="contents [&_button]:text-fg-secondary [&_button:hover]:text-fg-primary">
        <Button variant="ghost" size="icon-sm" aria-label="Copy message">
          <Copy />
        </Button>
        {side === "bot" && (
          <Button variant="ghost" size="icon-sm" aria-label="React with 👍">
            <ThumbsUp />
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Save for later">
          <Bookmark />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="More actions">
          <Ellipsis />
        </Button>
      </div>
    </BubbleToolbar>
  );
}

function Bot({
  first,
  last,
  minutes,
  children,
  below,
}: {
  first: boolean;
  last: boolean;
  minutes: number;
  children: string;
  below?: ReactNode;
}) {
  return (
    <BubbleArticle>
      <BubbleRow
        side="bot"
        first={first}
        last={last}
        avatar={avatar()}
        bubble={
          <BotBubble>
            <AgentMarkdown>{children}</AgentMarkdown>
          </BotBubble>
        }
        toolbar={<Toolbar side="bot" minutes={minutes} />}
        below={below}
      />
    </BubbleArticle>
  );
}

function Own({ first, minutes, children }: { first: boolean; minutes: number; children: string }) {
  return (
    <BubbleArticle>
      <BubbleRow
        side="own"
        first={first}
        last
        bubble={
          <OwnMessage tint={[255, 102, 178]} className={ownBubbleClass}>
            {children}
          </OwnMessage>
        }
        toolbar={<Toolbar side="own" minutes={minutes} />}
      />
    </BubbleArticle>
  );
}

const bubbles = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>("[data-bot-bubble], [data-own-bubble]"),
];
const gap = (a: HTMLElement, b: HTMLElement) =>
  Math.round(b.getBoundingClientRect().top - a.getBoundingClientRect().bottom);

/** One group: no time row, 4 between bubbles, the avatar beside the last. */
export const OneGroup: Story = {
  render: () => (
    <Column>
      <TimeDivider at={at(3)} first />
      <Bot first last={false} minutes={3}>
        One task is in review: **Review the checklist pull request**, with Ana.
      </Bot>
      <Bot first={false} last={false} minutes={3}>
        Two are in progress, and the billing copy is waiting on you.
      </Bot>
      <Bot first={false} last minutes={2}>
        Want me to nudge Ana?
      </Bot>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const [a, b, c] = bubbles(canvasElement);
    if (!a || !b || !c) throw new Error("Three bubbles");
    await expect(gap(a, b)).toBe(4);
    await expect(gap(b, c)).toBe(4);
    const style = getComputedStyle(a);
    // Radius 16, the corner next to the bot at 8; padding 12 by 16; the 14px body.
    await expect(style.borderTopLeftRadius).toBe("16px");
    await expect(style.borderBottomLeftRadius).toBe("8px");
    await expect([style.paddingTop, style.paddingLeft]).toEqual(["12px", "16px"]);
    await expect(style.fontSize).toBe("14px");
    // At most 70% of the 768 column.
    await expect(a.getBoundingClientRect().width).toBeLessThanOrEqual(768 * 0.7 + 1);
    // No time row: the only time outside the hidden toolbars is the divider's.
    const times = [...canvasElement.querySelectorAll("time")];
    await expect(times.filter((t) => !t.closest("[data-bubble-toolbar]")).length).toBe(1);
    await expect(times[0]?.closest("[data-time-divider]")).not.toBeNull();
    // One avatar, beside the last bubble, bottom-aligned.
    const avatars = canvasElement.querySelectorAll("[data-bubble-row] [data-bot-avatar]");
    await expect(avatars.length).toBe(1);
    const mark = avatars[0]?.getBoundingClientRect();
    await expect(Math.abs((mark?.bottom ?? 0) - c.getBoundingClientRect().bottom)).toBeLessThan(1);
  },
};

/** Several groups: yours on the right in the bot's colour, 16 between groups. */
export const SeveralGroups: Story = {
  render: () => (
    <Column>
      <TimeDivider at={at(12)} first />
      <Own first minutes={12}>
        What is in review right now?
      </Own>
      <Bot first last minutes={11}>
        One task: **Review the checklist pull request**, with Ana.
      </Bot>
      <Own first minutes={4}>
        Can you ask her to look today?
      </Own>
      <Bot first last={false} minutes={3}>
        I sent her a note.
      </Bot>
      <Bot first={false} last minutes={3}>
        She usually replies within the hour.
      </Bot>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const rows = [...canvasElement.querySelectorAll<HTMLElement>("[data-bubble-row]")];
    await expect(rows.length).toBe(5);
    const [own, reply] = bubbles(canvasElement);
    if (!own || !reply) throw new Error("Bubbles");
    // Your bubble: right-aligned, the corner next to you at 8.
    const column = canvasElement.querySelector('[role="log"]')?.getBoundingClientRect();
    await expect(Math.round(own.getBoundingClientRect().right)).toBe(
      Math.round(column?.right ?? 0),
    );
    await expect(getComputedStyle(own).borderBottomRightRadius).toBe("8px");
    await expect(getComputedStyle(own).borderTopRightRadius).toBe("16px");
    // 16 between groups, with no time row between them.
    await expect(gap(own, reply)).toBe(16);
  },
};

/**
 * The toolbar: the time and then the actions, floating over the bubble's bottom edge on its outer
 * side. Nothing moves when it shows, and the group keeps its 4px gaps. A play function cannot hover
 * for real (its pointer events are synthetic, so CSS :hover never applies), so this opens it the
 * other two ways, keyboard focus and a long press; team-bot-chat.spec.ts hovers with the mouse.
 */
export const Toolbar_: Story = {
  name: "Toolbar",
  render: () => (
    <Column>
      <TimeDivider at={at(3)} first />
      <Bot first last={false} minutes={3}>
        One task is in review: **Review the checklist pull request**, with Ana.
      </Bot>
      <Bot first={false} last={false} minutes={3}>
        Two are in progress, and the billing copy is waiting on you.
      </Bot>
      <Bot first={false} last minutes={2}>
        Want me to nudge Ana?
      </Bot>
      <Own first minutes={1}>
        Yes, please.
      </Own>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const all = [...canvasElement.querySelectorAll<HTMLElement>("*")];
    const place = () =>
      all.map((el) => {
        const r = el.getBoundingClientRect();
        return `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
      });
    // Measure once the type has loaded and the rows have slid in, so only the toolbar could move
    // anything.
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((animation) => animation.finished));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const before = place();
    const [first, second] = bubbles(canvasElement);
    const article = second?.closest("article");
    const toolbar = article?.querySelector<HTMLElement>("[data-bubble-toolbar]");
    const button = toolbar?.querySelector("button");
    if (!first || !second || !article || !toolbar || !button) throw new Error("A toolbar");
    await expect(getComputedStyle(toolbar).opacity).toBe("0");
    // Keyboard focus shows it.
    button.focus();
    await waitFor(() => expect(getComputedStyle(toolbar).opacity).toBe("1"));
    await expect(place()).toEqual(before);
    await expect(gap(first, second)).toBe(4);
    // The time first, then 24px icon buttons; over the bubble's top-right corner.
    await expect(toolbar.firstElementChild?.tagName).toBe("TIME");
    for (const control of toolbar.querySelectorAll("button"))
      await expect(control.getBoundingClientRect().height).toBe(24);
    const box = toolbar.getBoundingClientRect();
    const bubble = second.getBoundingClientRect();
    await expect(Math.round(box.right)).toBe(Math.round(bubble.right));
    // 12 over the bubble, its empty padding, and no taller than the two paddings and the gap between.
    await expect(Math.round(box.bottom - bubble.top)).toBe(12);
    await expect(box.height).toBeLessThanOrEqual(28);
    await expect(getComputedStyle(toolbar).borderRadius).toBe("8px");
    button.blur();
    await waitFor(() => expect(getComputedStyle(toolbar).opacity).toBe("0"));
    // A long press on a touch screen shows yours, at the bubble's right edge.
    const own = bubbles(canvasElement).at(-1);
    const ownArticle = own?.closest("article");
    const ownBar = ownArticle?.querySelector<HTMLElement>("[data-bubble-toolbar]");
    if (!own || !ownArticle || !ownBar) throw new Error("Your toolbar");
    fireEvent.pointerDown(own, { pointerType: "touch", clientX: 0, clientY: 0 });
    await waitFor(() => expect(ownArticle.hasAttribute("data-toolbar-open")).toBe(true));
    fireEvent.pointerUp(own, { pointerType: "touch" });
    await waitFor(() => expect(getComputedStyle(ownBar).opacity).toBe("1"));
    await expect(Math.round(ownBar.getBoundingClientRect().right)).toBe(
      Math.round(own.getBoundingClientRect().right),
    );
    await expect(place()).toEqual(before);
    // A tap anywhere else closes it.
    fireEvent.pointerDown(canvasElement, { pointerType: "touch" });
    await waitFor(() => expect(ownArticle.hasAttribute("data-toolbar-open")).toBe(false));
  },
};

/** A conversation across two days: a centred divider where each stretch starts, nothing else. */
export const TimeDividers: Story = {
  render: () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(9, 12, 0, 0);
    const today = new Date();
    today.setHours(Math.max(today.getHours() - 2, 0), 5, 0, 0);
    return (
      <Column>
        <TimeDivider at={yesterday.toISOString()} first />
        <Own first minutes={0}>
          Is the release checklist done?
        </Own>
        <Bot first last minutes={0}>
          Two items are left: the changelog and the screenshots.
        </Bot>
        <TimeDivider at={today.toISOString()} />
        <Own first minutes={0}>
          And now?
        </Own>
        <Bot first last minutes={0}>
          Both are done. The pull request is ready for review.
        </Bot>
      </Column>
    );
  },
  play: async ({ canvasElement }) => {
    const dividers = [...canvasElement.querySelectorAll<HTMLElement>("[data-time-divider]")];
    await expect(dividers.map((d) => d.textContent?.split(" ")[0])).toEqual(["Yesterday", "Today"]);
    const log = canvasElement.querySelector('[role="log"]');
    if (!log) throw new Error("The column");
    const column = log.getBoundingClientRect();
    for (const divider of dividers) {
      const style = getComputedStyle(divider);
      await expect(style.textAlign).toBe("center");
      await expect(style.fontSize).toBe("12px");
      // In the column, with no lines beside it.
      await expect(Math.round(divider.getBoundingClientRect().width)).toBe(
        Math.round(column.width),
      );
      await expect(divider.children.length).toBe(1);
    }
  },
};

/** A code block inside the bubble, at the bubble's full width. */
export const WithCode: Story = {
  render: () => (
    <Column>
      <Bot first last minutes={1}>
        {"To try the checklist locally:\n\n```sh\npnpm --filter @concors/desktop dev\n```"}
      </Bot>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const [bubble] = bubbles(canvasElement);
    const code = bubble?.querySelector("pre")?.closest("[data-code-block], div");
    if (!bubble || !code) throw new Error("A code block in the bubble");
    const inner = bubble.getBoundingClientRect().width - 32;
    await expect(Math.abs(code.getBoundingClientRect().width - inner)).toBeLessThan(1);
  },
};

/** What a reply made, under its bubble: work lines, aligned with its left edge. */
export const WithCardsAndWorkLines: Story = {
  render: () => (
    <Column>
      <Bot
        first
        last
        minutes={1}
        below={
          <MessageCards
            cards={[
              { kind: "action", id: ids.actionDone },
              { kind: "action", id: ids.actionAway },
            ]}
            view={view}
            actions={actions}
            machine={ids.you}
            workspace={null}
            connection={null}
            onSettled={() => undefined}
          />
        }
      >
        I read the pull request on your machine.
      </Bot>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const [bubble] = bubbles(canvasElement);
    const line = canvasElement.querySelector<HTMLElement>("[data-team-action]");
    if (!bubble || !line) throw new Error("A bubble and a work line");
    const left = bubble.getBoundingClientRect().left;
    await expect(Math.abs(line.getBoundingClientRect().left - left)).toBeLessThan(1);
    await expect(line.getBoundingClientRect().top).toBeGreaterThan(
      bubble.getBoundingClientRect().bottom,
    );
  },
};

/** The live status: the bot working, its avatar in the avatar column with the dots beside it. */
export const LiveStatus: Story = {
  render: () => (
    <Column>
      <Own first minutes={1}>
        Summarize the latest team notes
      </Own>
      <BubbleWorking
        role="status"
        aria-label={workingLabel(THINKING.label)}
        status={THINKING.word}
        avatar={avatar(true)}
      />
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const status = canvasElement.querySelector<HTMLElement>('[role="status"]');
    const [own] = bubbles(canvasElement);
    if (!status || !own) throw new Error("A working status under the bubble");
    await expect(status.getBoundingClientRect().top).toBeGreaterThan(
      own.getBoundingClientRect().bottom,
    );
    await expect(status.querySelector("[data-bot-avatar]")).not.toBeNull();
    // Three dots beside the avatar, centred on it, then "Thinking": the only word a team bot has.
    const mark = status.querySelector("[data-bot-avatar]");
    const dots = status.querySelector<HTMLElement>("[data-working-dots]");
    if (!mark || !dots) throw new Error("The working dots");
    const avatarBox = mark.getBoundingClientRect();
    await expect(dots.children).toHaveLength(3);
    const dotsBox = dots.getBoundingClientRect();
    await expect(dotsBox.left).toBeGreaterThan(avatarBox.right);
    // The row is a one-line reply tall (48): the avatar at its foot, the dots on its line.
    const rowBox = status.getBoundingClientRect();
    await expect(Math.abs(rowBox.bottom - avatarBox.bottom)).toBeLessThan(1);
    await expect(Math.abs(dotsBox.top + dotsBox.height / 2 - (rowBox.bottom - 24))).toBeLessThan(1);
    await expect(status.querySelector("[data-status-words]")?.textContent).toBe("Thinking");
    await expect(status).toHaveAccessibleName("Agent is working: Thinking");
  },
};

/**
 * A personal bot's turn says what it is doing in one short word after the dots, small and
 * secondary; the old word fades out before the new one fades in. The row's name says in full what
 * the turn does, for a screen reader.
 */
export const LiveStatusWithLabel: Story = {
  render: function Render() {
    const steps = [
      { word: "Reading", label: "Reading src/team/composer.tsx" },
      { word: "Searching", label: "Searching for working-status" },
    ];
    const [step, setStep] = useState(0);
    return (
      <Column>
        <Own first minutes={1}>
          Where is the working row drawn?
        </Own>
        <BubbleWorking
          role="status"
          aria-label={workingLabel(steps[step]?.label)}
          status={steps[step]?.word}
          avatar={avatar(true)}
        />
        <div className="mt-ds-6 flex justify-center">
          <Button size="sm" variant="secondary" onClick={() => setStep((n) => (n + 1) % 2)}>
            Next step
          </Button>
        </div>
      </Column>
    );
  },
  play: async ({ canvasElement }) => {
    const status = canvasElement.querySelector<HTMLElement>('[role="status"]');
    if (!status) throw new Error("A working status");
    await expect(status).toHaveAccessibleName("Agent is working: Reading src/team/composer.tsx");
    const words = status.querySelector<HTMLElement>("[data-status-words]");
    const dots = status.querySelector<HTMLElement>("[data-working-dots]");
    if (!words || !dots) throw new Error("Dots, then words");
    await expect(words.getBoundingClientRect().left).toBeGreaterThan(
      dots.getBoundingClientRect().right,
    );
    await expect(getComputedStyle(words).fontSize).toBe("12px");
    const next = [...canvasElement.querySelectorAll("button")].find(
      (b) => b.textContent === "Next step",
    );
    if (!next) throw new Error("The Next step button");
    fireEvent.click(next);
    await waitFor(() =>
      expect(status).toHaveAccessibleName("Agent is working: Searching for working-status"),
    );
    // The old words fade out where they were first, alone: never two sets of words at once.
    await expect(status.querySelector("[data-status-leaving]")?.textContent).toBe("Reading");
    await expect(status.querySelector("[data-status-words]")).toBeNull();
    // Then the new ones fade in in their place.
    await waitFor(() =>
      expect(status.querySelector("[data-status-words]")?.textContent).toBe("Searching"),
    );
    await expect(status.querySelector("[data-status-leaving]")).toBeNull();
  },
};

const REPLY = [
  "The checklist pull request",
  "The checklist pull request is in review with Ana.",
  "The checklist pull request is in review with Ana. Two comments are open, both about the empty state copy.",
  "The checklist pull request is in review with Ana. Two comments are open, both about the empty state copy.\n\nCI is green on the latest push, so it can merge once Ana approves.",
];

/** A reply being written, a step of words at a time, as a team bot's stream sends them. */
/** A reply being written; with no `word`, a team bot's (Thinking). */
function Writing({
  steps,
  word = THINKING.word,
  label,
}: {
  steps: string[];
  word?: string | undefined;
  label?: string;
}) {
  const [step, setStep] = useState(-1);
  const text = steps[step] ?? "";
  return (
    <Column>
      <Own first minutes={1}>
        Where is the checklist pull request?
      </Own>
      <BubbleLive
        {...(text
          ? { "data-team-stream": "turn", "aria-busy": true }
          : { role: "status", "aria-label": workingLabel(label ?? word) })}
        status={word}
        text={text}
        avatar={avatar(true)}
      >
        {(written) => <AgentMarkdown>{written}</AgentMarkdown>}
      </BubbleLive>
      <div className="mt-ds-6 flex justify-center gap-ds-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={step >= steps.length - 1}
          onClick={() => setStep((n) => n + 1)}
        >
          More words
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setStep(-1)}>
          Start again
        </Button>
      </div>
    </Column>
  );
}

const press = (root: HTMLElement, name: string) => {
  const button = [...root.querySelectorAll("button")].find((b) => b.textContent === name);
  if (!button) throw new Error("A " + name + " button");
  fireEvent.click(button);
};
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** A reply to write by hand: press More words to hand over, then to stream. */
export const WritingAReply: Story = { render: () => <Writing steps={REPLY} /> };

/**
 * The hand-over: the working row turns into the reply's bubble in place. The avatar is the same
 * element throughout (it never mounts again), the dots fade out where they were as the bubble fades
 * and rises in from the same spot, growing out of the dots' size.
 */
export const HandOver: Story = {
  render: () => <Writing steps={REPLY} />,
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>("[data-bubble-row='bot']");
    const mark = row?.querySelector("[data-bot-avatar]");
    if (!row || !mark) throw new Error("The working row and its avatar");
    await expect(row).toHaveAccessibleName("Agent is working: Thinking");
    await expect(row.querySelector("[data-status-words]")?.textContent).toBe("Thinking");
    const dots = row.querySelector("[data-live-status]")?.getBoundingClientRect();
    if (!dots) throw new Error("The dots");
    const before = mark.getBoundingClientRect().top;
    press(canvasElement, "More words");
    const bubble = row.querySelector<HTMLElement>("[data-live-bubble]");
    if (!bubble) throw new Error("The reply's bubble");
    // The same row and the same avatar, now beside the bubble.
    await expect(canvasElement.querySelector("[data-bubble-row='bot']")).toBe(row);
    await expect(row.querySelector("[data-bot-avatar]")).toBe(mark);
    await expect(row.getAttribute("role")).toBeNull();
    // The dots leave from where they were, over the bubble's corner.
    const leaving = row.querySelector<HTMLElement>("[data-live-status='leaving']");
    if (!leaving) throw new Error("The dots, leaving");
    // Its word left at once, as the reply's words arrived: only the dots fade.
    await expect(leaving.querySelector("[data-status-words], [data-status-leaving]")).toBeNull();
    await expect(getComputedStyle(leaving).position).toBe("absolute");
    await expect(Math.abs(leaving.getBoundingClientRect().left - dots.left)).toBeLessThan(1);
    // The dots and the reply's letters never share a frame: while the dots show at all, the bubble
    // has not begun to.
    const opacity = (element: Element) => Number(getComputedStyle(element).opacity);
    const shared: number[] = [];
    while (leaving.isConnected) {
      if (opacity(leaving) > 0.01 && opacity(bubble) > 0.01) shared.push(opacity(bubble));
      await frame();
    }
    await expect(shared).toEqual([]);
    // The working row is a one-line bubble tall, so the avatar holds its place as the first line
    // arrives: on every frame of the hand-over, and once it has settled.
    const place = before;
    await frame();
    await expect(Math.abs(mark.getBoundingClientRect().top - place)).toBeLessThan(0.5);
    await waitFor(() => expect(row.querySelector("[data-live-status]")).toBeNull());
    await waitFor(() => expect(bubble.style.height).toBe(""));
    await expect(Math.abs(mark.getBoundingClientRect().top - place)).toBeLessThan(0.5);
    await expect(Math.abs(bubble.getBoundingClientRect().height - 48)).toBeLessThan(0.5);
    await expect(row.querySelector("[data-bot-avatar]")).toBe(mark);
  },
};

/**
 * A streamed reply: each new run of words fades in from dim (a highlight over just those words),
 * what was already shown is never dimmed again, and the bubble grows to fit from one size to the
 * next rather than jumping.
 */
export const StreamedReply: Story = {
  render: () => <Writing steps={REPLY} />,
  play: async ({ canvasElement }) => {
    press(canvasElement, "More words");
    const bubble = await waitFor(() => {
      const found = canvasElement.querySelector<HTMLElement>("[data-live-bubble]");
      if (!found) throw new Error("The reply's bubble");
      return found;
    });
    await waitFor(() => expect(bubble.style.height).toBe(""));
    const fresh = () =>
      Array.from({ length: 8 }, (_, level) => [
        ...(CSS.highlights.get(`fresh-text-${level}`) ?? []),
      ])
        .flat()
        .map((range) => (range as Range).toString())
        .join("");
    const before = bubble.getBoundingClientRect();
    press(canvasElement, "More words");
    // Only the new words are dim, at once, before the frame paints.
    await expect(fresh()).toBe(" is in review with Ana.");
    await expect(bubble.textContent).toContain(REPLY[1]);
    await frame();
    const moving = bubble.getBoundingClientRect();
    await expect(moving.width).toBeGreaterThanOrEqual(before.width);
    await waitFor(() => expect(fresh()).toBe(""));
    press(canvasElement, "More words");
    await waitFor(() => expect(bubble.style.height).toBe(""));
    press(canvasElement, "More words");
    // A paragraph more: the height moves rather than jumps, and what is drawn is the height held
    // on that frame (nothing delays it).
    await frame();
    const next = bubble.getBoundingClientRect().height;
    if (bubble.style.height)
      await expect(Math.abs(next - Number.parseFloat(bubble.style.height))).toBeLessThan(1);
    await waitFor(() => expect(bubble.style.height).toBe(""));
    await expect(bubble.getBoundingClientRect().height).toBeGreaterThan(next);
    await expect(fresh()).toBe("");
  },
};

export const ShortFirstParagraph: Story = {
  render: () => (
    <Writing steps={["Yes.", "Yes.\n\nOne", "Yes.\n\nOne more detail about that change."]} />
  ),
  play: async ({ canvasElement }) => {
    const width = () => canvasElement.querySelector<HTMLElement>("[data-live-bubble]")?.offsetWidth;
    press(canvasElement, "More words");
    await waitFor(() => expect(width()).toBeGreaterThan(0));
    const first = width();
    press(canvasElement, "More words");
    await waitFor(() => expect(width()).toBeGreaterThan(first ?? 0));
    const settled = width();
    press(canvasElement, "More words");
    await frame();
    await expect(width()).toBe(settled);
  },
};

/**
 * However a second line starts, the bubble has its final width from that moment: a list's second
 * item, a code block or a line break is as good as a wrap, and what follows only makes it taller.
 */
const secondLines: Record<string, string[]> = {
  "a list": ["- One", "- One\n- Two", "- One\n- Two, which goes on for quite a few more words"],
  "a code block": ["```sh\npnpm test", "```sh\npnpm test\npnpm --filter desktop dev --port 1420"],
  "a line break": ["Yes.", "Yes.  \nOne", "Yes.  \nOne more detail about that change."],
};
export const SecondLines: Story = {
  render: () => (
    <>
      {Object.entries(secondLines).map(([name, steps]) => (
        <section key={name} aria-label={name}>
          <Writing steps={steps} />
        </section>
      ))}
    </>
  ),
  play: async ({ canvasElement }) => {
    for (const [name, steps] of Object.entries(secondLines)) {
      const root = canvasElement.querySelector<HTMLElement>(`[aria-label="${name}"]`);
      if (!root) throw new Error(name);
      const box = () => root.querySelector<HTMLElement>("[data-message-box]");
      const bubble = () => root.querySelector<HTMLElement>("[data-live-bubble]");
      // One line, or the first of a code block, then each step after it.
      const widths: number[] = [];
      for (const _ of steps) {
        press(root, "More words");
        await waitFor(() => expect(bubble()).not.toBeNull());
        await frame();
        widths.push(bubble()?.offsetWidth ?? 0);
      }
      const row = box()?.parentElement?.offsetWidth ?? 0;
      const last = widths.at(-1) ?? 0;
      await expect(last).toBeGreaterThan(row * 0.6);
      // Its final width at its second line, and never another after it.
      await expect(widths.at(-2)).toBe(last);
    }
  },
};

/** A team bot's reply, in its bubbles: the words so far, all of `text`, or once it is stored. */
function InBubbles({ text, stored = false }: { text: string; stored?: boolean }) {
  const parts = replyParts(text);
  const drawn = parts.map((part) => <AgentMarkdown key={part}>{part}</AgentMarkdown>);
  return stored ? (
    <BubbleRow
      side="bot"
      first
      last
      still
      avatar={avatar()}
      bubble={<BubbleParts parts={drawn} />}
    />
  ) : (
    <BubbleLive
      status={THINKING.word}
      text={parts.at(-1) ?? ""}
      earlier={parts.length > 1 && <BubbleParts parts={drawn.slice(0, -1)} />}
      paragraph={parts.length - 1}
      avatar={avatar(true)}
    >
      {(written) => written && <AgentMarkdown>{written}</AgentMarkdown>}
    </BubbleLive>
  );
}

/**
 * A reply of several bubbles: each has its own first and second line. The one with the code keeps
 * the width it was written at when the next starts and once the reply is stored, and the short one
 * after it stays as wide as its words.
 */
export const WidthInEachBubble: Story = {
  render: () => {
    const code = "Run these:\n\n```sh\npnpm test\n```";
    return (
      <Column>
        <InBubbles text={code} />
        <InBubbles text={code + "\n\nThen open it."} />
        <InBubbles text={code + "\n\nThen open it."} stored />
      </Column>
    );
  },
  play: async ({ canvasElement }) => {
    const [alone, ...rows] = [
      ...canvasElement.querySelectorAll<HTMLElement>('[data-bubble-row="bot"]'),
    ].map((row) =>
      [...row.querySelectorAll<HTMLElement>("[data-bot-bubble]")].map((b) => b.offsetWidth),
    );
    const width = alone?.[0] ?? 0;
    await expect(width).toBeGreaterThan(0);
    for (const [withCode, short] of rows) {
      await expect(withCode).toBe(width);
      await expect(short).toBeLessThan(width / 2);
    }
  },
};

/**
 * Several paragraphs in a reply's first words: their bubbles take the dots' place together, once the
 * dots are gone. One written after them arrives on its own, and those above it do not move again.
 */
export const SeveralAtOnce: Story = {
  render: function Render() {
    const [text, setText] = useState("");
    return (
      <Column>
        <InBubbles text={text} />
        <div className="mt-ds-6 flex justify-center">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setText((t) => (t ? t + "\n\nThree." : "One.\n\nTwo."))}
          >
            Reply
          </Button>
        </div>
      </Column>
    );
  },
  play: async ({ canvasElement }) => {
    const bubbles = () => [...canvasElement.querySelectorAll<HTMLElement>("[data-bot-bubble]")];
    /** The one entrance each bubble makes, itself or with what it sits in. */
    const entrances = () =>
      bubbles().map((bubble) => {
        const found: Animation[] = [];
        for (let at: HTMLElement | null = bubble; at && at !== canvasElement; at = at.parentElement)
          found.push(...at.getAnimations());
        return found;
      });
    press(canvasElement, "Reply");
    await waitFor(() => expect(bubbles()).toHaveLength(2));
    const first = entrances();
    for (const found of first) {
      await expect(found).toHaveLength(1);
      await expect(found[0]?.effect?.getComputedTiming()).toMatchObject({ delay: 100 });
    }
    await Promise.all(first.flat().map((entrance) => entrance.finished));
    press(canvasElement, "Reply");
    await waitFor(() => expect(bubbles()).toHaveLength(3));
    await expect(entrances().map((found) => found.length)).toEqual([0, 0, 1]);
  },
};

/**
 * While the turn says what it is doing, one short word follows the dots until the reply starts. The
 * row's accessible name says in full what it does; the row itself names no file.
 */
export const HandOverWithLabel: Story = {
  render: () => <Writing steps={REPLY} word="Reading" label="Reading pulls/checklist.md" />,
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>("[data-bubble-row='bot']");
    if (!row) throw new Error("The working row");
    await expect(row).toHaveAccessibleName("Agent is working: Reading pulls/checklist.md");
    await expect(row.querySelector("[data-status-words]")?.textContent).toBe("Reading");
  },
};

/**
 * Two tools in a row that give the same word (two files read one after the other): the word stays
 * as it is, without fading out and in again, while the row's accessible name follows the tool.
 */
export const SameWordHolds: Story = {
  render: function Render() {
    const labels = ["Reading src/team/composer.tsx", "Reading src/team/working-face.ts"];
    const [step, setStep] = useState(0);
    return (
      <Column>
        <BubbleWorking
          role="status"
          aria-label={workingLabel(labels[step])}
          status="Reading"
          loader="sweep"
          avatar={avatar(true)}
        />
        <div className="mt-ds-6 flex justify-center">
          <Button size="sm" variant="secondary" onClick={() => setStep(1)}>
            Next file
          </Button>
        </div>
      </Column>
    );
  },
  play: async ({ canvasElement }) => {
    const status = canvasElement.querySelector<HTMLElement>('[role="status"]');
    const words = status?.querySelector("[data-status-words]");
    if (!status || !words) throw new Error("The word");
    press(canvasElement, "Next file");
    await waitFor(() =>
      expect(status).toHaveAccessibleName("Agent is working: Reading src/team/working-face.ts"),
    );
    for (let i = 0; i < 10; i++) {
      await frame();
      await expect(status.querySelector("[data-status-leaving]")).toBeNull();
      await expect(status.querySelector("[data-status-words]")).toBe(words);
    }
  },
};

/**
 * Reduced motion: the bubble takes the dots' place at once and at its size, and the words simply
 * appear (no highlight). The dots hold still (styles.css).
 */
export const ReducedMotion: Story = {
  render: () => <Writing steps={REPLY} />,
  beforeEach: () => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      const list = real(query);
      if (!query.includes("prefers-reduced-motion")) return list;
      const reduced: MediaQueryList = {
        matches: true,
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      };
      return reduced;
    };
    return () => {
      window.matchMedia = real;
    };
  },
  play: async ({ canvasElement }) => {
    press(canvasElement, "More words");
    const row = canvasElement.querySelector<HTMLElement>("[data-bubble-row='bot']");
    const bubble = row?.querySelector<HTMLElement>("[data-live-bubble]");
    if (!row || !bubble) throw new Error("The reply's bubble");
    await expect(row.querySelector("[data-live-status]")).toBeNull();
    press(canvasElement, "More words");
    await expect(bubble.style.height).toBe("");
    const fresh = Array.from(
      { length: 8 },
      (_, level) => CSS.highlights.get(`fresh-text-${level}`)?.size ?? 0,
    ).reduce((a, b) => a + b, 0);
    await expect(fresh).toBe(0);
  },
};

const WHOLE =
  "The shop on the corner opens at seven, but the owner is usually there by six, sweeping the step and putting out crates of oranges. By eight there is a line for coffee, mostly regulars who do not need to order out loud. On rainy days the windows fog up and people stay longer than they planned.";

/** A stored reply as a bot's own chat draws it (agents/bubble-message.tsx): written out, paced. */
function WrittenReply({ text }: { text: string }) {
  const written = usePacedText(text, true);
  return (
    <BubbleArticle>
      <BubbleRow
        side="bot"
        first
        last
        avatar={avatar()}
        bubble={
          <LiveBubble text={written.text}>
            <AgentMarkdown>{written.text}</AgentMarkdown>
          </LiveBubble>
        }
        toolbar={!written.writing && <Toolbar side="bot" minutes={0} />}
      />
    </BubbleArticle>
  );
}

function Whole() {
  const [replied, setReplied] = useState(0);
  return (
    <Column>
      <Own first minutes={1}>
        Give me a test paragraph
      </Own>
      {replied ? (
        <WrittenReply key={replied} text={WHOLE} />
      ) : (
        <BubbleWorking avatar={avatar(true)} status={THINKING.word} />
      )}
      <div className="mt-ds-6 flex justify-center gap-ds-2">
        <Button size="sm" variant="secondary" onClick={() => setReplied((n) => n + 1)}>
          Reply at once
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setReplied(0)}>
          Start again
        </Button>
      </div>
    </Column>
  );
}

/**
 * A harness that hands over its whole reply at once: the paragraph is still written out, whole
 * words at a time from its first, rather than dropped on the page (usePacedText). It only ever
 * grows, and its toolbar waits for its last word.
 */
export const ReplyArrivesWhole: Story = {
  render: () => <Whole />,
  play: async ({ canvasElement }) => {
    press(canvasElement, "Reply at once");
    const bubble = canvasElement.querySelector<HTMLElement>("[data-live-bubble]");
    if (!bubble) throw new Error("The reply's bubble");
    const first = bubble.textContent;
    await expect(first.length).toBeGreaterThan(0);
    await expect(first.length).toBeLessThan(WHOLE.length);
    const seen = [first];
    while (bubble.textContent !== WHOLE) {
      await frame();
      const now = bubble.textContent;
      if (now === seen.at(-1)) continue;
      // Only ever more of the same reply, ending on a whole word.
      await expect(WHOLE.startsWith(now)).toBe(true);
      await expect(now.length).toBeGreaterThan(seen.at(-1)?.length ?? 0);
      // Markdown drops the space a run ends on.
      await expect(WHOLE[now.length] ?? " ").toBe(" ");
      seen.push(now);
    }
    // Written over several frames, not in one.
    await expect(seen.length).toBeGreaterThan(5);
    await waitFor(() =>
      expect(canvasElement.querySelector("[aria-label='Copy message']")).not.toBeNull(),
    );
  },
};

/**
 * A reply stored 100ms after its first words, before any of them had been drawn: the stored row
 * carries on the hand-over from there, so its words still fade in, beside an avatar that holds still
 * and with the dots already gone.
 */
export const StoredAtOnce: Story = {
  render: function Render() {
    const [phase, setPhase] = useState<"working" | "writing" | "stored">("working");
    const text = "Done, the checklist is up to date.";
    return (
      <Column>
        <Own first minutes={0}>
          Update the checklist
        </Own>
        {phase === "stored" ? (
          <BubbleRow
            side="bot"
            first
            last
            takesOver={{ into: 100 }}
            avatar={avatar()}
            bubble={
              <BotBubble>
                <AgentMarkdown>{text}</AgentMarkdown>
              </BotBubble>
            }
          />
        ) : (
          <BubbleLive
            status={THINKING.word}
            text={phase === "writing" ? text : ""}
            avatar={avatar(true)}
          >
            {(written) => written && <AgentMarkdown>{written}</AgentMarkdown>}
          </BubbleLive>
        )}
        <div className="mt-ds-6 flex justify-center">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setPhase("writing");
              setTimeout(() => setPhase("stored"), 100);
            }}
          >
            Reply
          </Button>
        </div>
      </Column>
    );
  },
  play: async ({ canvasElement }) => {
    press(canvasElement, "Reply");
    const stored = await waitFor(() => {
      const box = canvasElement.querySelector<HTMLElement>(
        '[data-bubble-row="bot"] [data-message-box]',
      );
      if (!box || canvasElement.querySelector("[data-live-bubble], [data-live-status]"))
        throw new Error("Not stored yet");
      return box;
    });
    // What is left of the hand-over: all of the bubble's own fade, from nothing.
    const [fade] = stored.getAnimations();
    if (!fade) throw new Error("The stored reply's entrance");
    await expect(fade.effect?.getComputedTiming()).toMatchObject({ delay: 0, duration: 100 });
    const row = stored.closest<HTMLElement>("[data-bubble-row]");
    await expect(row?.getAnimations()).toHaveLength(0);
    await fade.finished;
    await expect(getComputedStyle(stored).opacity).toBe("1");
  },
};

/**
 * Right after you send, the working row arrives like a message (fade and rise), starting once
 * your message's own entrance has finished, rather than appearing at full in one frame.
 */
export const WorkingArrives: Story = {
  render: () => (
    <Column>
      <Own first minutes={0}>
        Where is the checklist pull request?
      </Own>
      <BubbleLive
        role="status"
        aria-label={workingLabel(THINKING.label)}
        status={THINKING.word}
        text=""
        arriveAfter={200}
        avatar={avatar(true)}
      />
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>("[data-bubble-row='bot']");
    if (!row) throw new Error("The working row");
    await expect(row.style.animationDelay).toBe("200ms");
    await expect(row.style.animationFillMode).toBe("backwards");
    // Held back: still clear while your message comes in.
    await expect(Number(getComputedStyle(row).opacity)).toBeLessThan(0.05);
    await waitFor(() => expect(Number(getComputedStyle(row).opacity)).toBe(1), { timeout: 1500 });
  },
};

/**
 * A conversation opened while a reply is being written: the words already there are simply
 * there (no entrance, no fade); only what arrives from now on moves.
 */
export const OpenedMidReply: Story = {
  render: () => (
    <Column>
      <Own first minutes={2}>
        Where is the checklist pull request?
      </Own>
      <BubbleLive data-team-stream="turn" text={REPLY[1] ?? ""} avatar={avatar(true)}>
        {(written) => <AgentMarkdown>{written}</AgentMarkdown>}
      </BubbleLive>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const bubble = canvasElement.querySelector<HTMLElement>("[data-live-bubble]");
    if (!bubble) throw new Error("The reply's bubble");
    await expect(bubble.getAnimations().length).toBe(0);
    await expect(Number(getComputedStyle(bubble).opacity)).toBe(1);
    const fresh = Array.from(
      { length: 8 },
      (_, level) => CSS.highlights.get(`fresh-text-${level}`)?.size ?? 0,
    ).reduce((a, b) => a + b, 0);
    await expect(fresh).toBe(0);
  },
};

const FACES: { face: WorkingFace; note: string }[] = [
  {
    face: { state: "thinking", loader: "pulse", word: "Thinking", label: "Thinking" },
    note: "No tool yet",
  },
  {
    face: {
      state: "reading",
      loader: "sweep",
      word: "Reading",
      label: "Reading src/team/composer.tsx",
    },
    note: "Read",
  },
  {
    face: {
      state: "searching",
      loader: "orbit",
      word: "Searching",
      label: "Searching for working-status",
    },
    note: "Grep",
  },
  {
    face: {
      state: "working",
      loader: "leapfrog",
      word: "Working",
      label: "Editing src/team/composer.tsx",
    },
    note: "Edit",
  },
  {
    face: { state: "planning", loader: "pulse", word: "Planning", label: "Planning" },
    note: "Checklist",
  },
  {
    face: {
      state: "needsInput",
      loader: "still",
      word: "Waiting",
      label: "Waiting for your approval",
    },
    note: "Approval",
  },
];

/**
 * A personal bot's working row says what its turn is doing (working-face.ts): the character's
 * state and the dots' motion, at the bubble chat's 24 and a channel's 36. Every loader is the same
 * three round dots in the same box; only how they move differs. `success` plays once when the
 * reply's first words arrive, then settles to idle.
 */
export const WorkingFaces: Story = {
  render: () => (
    <Column>
      <div className="grid grid-cols-[auto_auto_1fr] items-center gap-x-ds-6 gap-y-ds-4">
        {FACES.map(({ face, note }) => (
          <Fragment key={face.state}>
            <span className="text-xs text-fg-secondary">{note}</span>
            <span className="flex items-center gap-ds-3">
              <BotAvatar
                name={bot?.name ?? "scout"}
                appearance={bot?.appearance}
                size={24}
                working
                state={face.state}
              />
              <BotAvatar
                name={bot?.name ?? "scout"}
                appearance={bot?.appearance}
                size={36}
                working
                state={face.state}
              />
            </span>
            <span data-face={face.state}>
              <WorkingStatus label={face.word} loader={face.loader} />
            </span>
          </Fragment>
        ))}
        <span className="text-xs text-fg-secondary">First words</span>
        <span className="flex items-center gap-ds-3">
          <BotAvatar
            name={bot?.name ?? "scout"}
            appearance={bot?.appearance}
            size={24}
            state="success"
          />
          <BotAvatar
            name={bot?.name ?? "scout"}
            appearance={bot?.appearance}
            size={36}
            state="success"
          />
        </span>
        <span />
      </div>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const loaders = [...canvasElement.querySelectorAll<HTMLElement>("[data-face] [data-loader]")];
    await expect(loaders.map((l) => l.dataset["loader"])).toEqual([
      "pulse",
      "sweep",
      "orbit",
      "leapfrog",
      "pulse",
      "still",
    ]);
    // The same box for every loader, so one takes another's place with nothing moving.
    const [first] = loaders;
    if (!first) throw new Error("The loaders");
    const box = first.getBoundingClientRect();
    // Read all frames together so Storybook's instrumentation cannot advance the
    // animation between measuring the dots and checking their alignment.
    const shapes = loaders.map((loader) => {
      const r = loader.getBoundingClientRect();
      return {
        sameSize: Math.abs(r.width - box.width) < 0.5 && Math.abs(r.height - box.height) < 0.5,
        dots: [...loader.children].map((dot) => {
          const style = getComputedStyle(dot);
          return [style.width, style.borderRadius];
        }),
      };
    });
    await expect(shapes).toEqual(
      FACES.map(() => ({ sameSize: true, dots: Array(3).fill(["4px", "50%"]) })),
    );
    const states = FACES.map(({ face }) => ({
      avatar: !!canvasElement.querySelector(`[data-character-state="${face.state}"]`),
      word: canvasElement.querySelector(`[data-face="${face.state}"] [data-status-words]`)
        ?.textContent,
    }));
    await expect(states).toEqual(FACES.map(({ face }) => ({ avatar: true, word: face.word })));
  },
};

/** A change of what the bot does cross-fades the loaders in the dots' own box, as the words do. */
export const LoaderChanges: Story = {
  render: function Render() {
    const [step, setStep] = useState(0);
    const face = FACES[step % FACES.length]?.face ?? { state: "thinking", loader: "pulse" };
    return (
      <Column>
        <BubbleWorking
          role="status"
          aria-label={workingLabel(face.label)}
          status={face.word}
          loader={face.loader}
          avatar={
            <BotAvatar
              name={bot?.name ?? "scout"}
              appearance={bot?.appearance}
              size={24}
              working
              state={face.state}
            />
          }
        />
        <div className="mt-ds-6 flex justify-center">
          <Button size="sm" variant="secondary" onClick={() => setStep((n) => n + 1)}>
            Next step
          </Button>
        </div>
      </Column>
    );
  },
  play: async ({ canvasElement }) => {
    const next = [...canvasElement.querySelectorAll("button")].find(
      (b) => b.textContent === "Next step",
    );
    if (!next) throw new Error("The Next step button");
    // The outgoing label is absent from data-status-words during the fade.
    // Compare the positions of the actual new words once each has arrived.
    const advance = async (kind: string, label: string) => {
      fireEvent.click(next);
      return waitFor(
        () => {
          const words = canvasElement.querySelector("[data-status-words]");
          if (words?.textContent !== label || canvasElement.querySelector("[data-loader-leaving]"))
            throw new Error("Waiting for " + label);
          expect(canvasElement.querySelector("[data-loader]")).toHaveAttribute("data-loader", kind);
          return words.getBoundingClientRect().left;
        },
        { timeout: 4000 },
      );
    };
    const left = await advance("sweep", "Reading");
    await expect(await advance("orbit", "Searching")).toBe(left);
  },
};

/** A floating bot chat's size: 360 wide, 560 tall. */
const NARROW = { width: 360, height: 560 };

/** Each frame's box of `element` for `ms`, from the next frame. */
async function frames(element: () => HTMLElement | null, ms: number) {
  const boxes: DOMRect[] = [];
  const until = performance.now() + ms;
  while (performance.now() < until) {
    await frame();
    const found = element();
    if (found) boxes.push(found.getBoundingClientRect());
  }
  return boxes;
}

/**
 * A reply streaming in a floating chat's 360 column: the bubble is as wide as its words at once,
 * with nothing easing its width, and from its first wrapped line on it keeps its full width and only
 * grows downward, a whole pixel at a time.
 */
export const StreamingNarrow: Story = {
  render: () => (
    <div style={{ width: NARROW.width }}>
      <Writing steps={REPLY} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const bubble = () => canvasElement.querySelector<HTMLElement>("[data-live-bubble]");
    const seen: DOMRect[] = [];
    for (const _ of REPLY) {
      press(canvasElement, "More words");
      seen.push(...(await frames(bubble, 400)));
    }
    const wrapped = seen.findIndex((box) => box.height > 48.5);
    await expect(wrapped).toBeGreaterThan(-1);
    const full = seen[wrapped]?.width ?? 0;
    for (const box of seen.slice(wrapped)) {
      await expect(Math.abs(box.width - full)).toBeLessThan(0.5);
      await expect(Math.abs(box.height - Math.round(box.height))).toBeLessThan(0.01);
    }
    // Nothing holds its width: it is its natural one on every frame.
    await expect(bubble()?.style.width).toBe("");
  },
};

const THREAD = [
  "Where are we on the release?",
  "On track: Ana is reviewing the pull request now.",
  "Is the Linux build green?",
  "Yes. The last three runs passed, and the AUR package published.",
  "And the Mac build?",
  "Green too. Notarization took four minutes, which is normal.",
  "Any open bugs for this release?",
  "One: the empty state copy in the composer. Ana has a fix ready for review.",
  "When is the cut-off?",
  "Thursday at noon. Anything merged after that goes in the next release.",
];

/** A full floating chat, kept at its end as the conversation keeps it (glide-end.ts). */
function FullThread() {
  const [sent, setSent] = useState(false);
  const foot = useCallback((column: HTMLDivElement) => observeFoot(column, () => true), []);
  // Opened at its end, once.
  const opened = useCallback((log: HTMLDivElement | null) => {
    if (log) log.scrollTop = log.scrollHeight;
  }, []);
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div className="bg-canvas p-ds-6">
        <div
          role="log"
          aria-label="Messages"
          className="overflow-y-auto bg-surface px-ds-4"
          style={NARROW}
          ref={opened}
        >
          <div ref={foot} className="py-ds-group">
            {THREAD.map((text, index) =>
              index % 2 ? (
                <Bot key={text} first last minutes={30 - index}>
                  {text}
                </Bot>
              ) : (
                <Own key={text} first minutes={30 - index}>
                  {text}
                </Own>
              ),
            )}
            {sent && (
              <>
                <Own first minutes={0}>
                  Then let us keep Thursday.
                </Own>
                <BubbleWorking
                  role="status"
                  aria-label={workingLabel(THINKING.label)}
                  status={THINKING.word}
                  avatar={avatar(true)}
                  arriveAfter={200}
                />
              </>
            )}
          </div>
        </div>
        <Button size="sm" variant="secondary" className="mt-ds-4" onClick={() => setSent(true)}>
          Send
        </Button>
      </div>
    </TeamContext.Provider>
  );
}

/**
 * Sending in a full chat: the thread glides up by what was added on the entrance's own length and
 * curve, over many frames, instead of jumping in one.
 */
export const FullThreadSend: Story = {
  render: () => <FullThread />,
  play: async ({ canvasElement }) => {
    const log = canvasElement.querySelector<HTMLElement>('[role="log"]');
    const first = log?.querySelector<HTMLElement>("[data-bubble-row]");
    if (!log || !first) throw new Error("The thread");
    await waitFor(() =>
      expect(log.scrollHeight - log.clientHeight - log.scrollTop).toBeLessThan(1),
    );
    const from = log.scrollTop;
    // Each frame, before the glide's own step in it: whether it is gliding, and where the log is.
    const seen: { gliding: boolean; top: number }[] = [];
    let polling = true;
    const poll = () => {
      seen.push({ gliding: gliding(log), top: log.scrollTop });
      if (polling) requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
    press(canvasElement, "Send");
    await waitFor(() =>
      expect(log.scrollHeight - log.clientHeight - log.scrollTop).toBeLessThan(1),
    );
    await waitFor(() => expect(gliding(log)).toBe(false));
    polling = false;
    const to = log.scrollTop;
    await expect(to - from).toBeGreaterThan(80);
    // The first frame painted after sending still shows the thread where it was: it then glides up
    // to its end rather than being there at once.
    const started = seen.findIndex((frame) => frame.gliding);
    await expect(started).toBeGreaterThan(-1);
    await expect(seen[started]?.top).toBe(from);
  },
};

/**
 * A personal bot's hand-over: one avatar from the working row to its reply, the same element, and
 * neither the avatar nor the row moves when the first words take the status's place or when the
 * status leaves.
 */
export const PersonalHandOver: Story = {
  render: () => (
    <div style={{ width: NARROW.width }}>
      <Writing steps={REPLY.slice(0, 2)} word="Working" label="Editing src/team/composer.tsx" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>("[data-bubble-row='bot']");
    const mark = row?.querySelector<HTMLElement>("[data-bot-avatar]");
    if (!row || !mark) throw new Error("The working row and its avatar");
    const place = mark.getBoundingClientRect().top;
    const height = row.getBoundingClientRect().height;
    press(canvasElement, "More words");
    const boxes = await frames(() => mark, 400);
    for (const box of boxes) await expect(Math.abs(box.top - place)).toBeLessThan(0.5);
    await waitFor(() => expect(row.querySelector("[data-live-status]")).toBeNull());
    await expect(Math.abs(row.getBoundingClientRect().height - height)).toBeLessThan(0.5);
    await expect(canvasElement.querySelectorAll("[data-bot-avatar]")).toHaveLength(1);
    await expect(row.querySelector("[data-bot-avatar]")).toBe(mark);
  },
};

const WAITING = workingFace([], "turn", "approval");
const WORKING: WorkingFace = {
  state: "working",
  loader: "leapfrog",
  word: "Working",
  label: "Running pnpm test",
};

/** A personal bot's row through an approval: buttons stand in for the turn's next steps. */
function AfterApproval() {
  const [face, setFace] = useState<WorkingFace>(WAITING);
  const [text, setText] = useState("");
  const shown = useSteadyFace(face) ?? face;
  return (
    <Column>
      <Own first minutes={0}>
        Commit the composer copy
      </Own>
      <BubbleLive
        {...(text
          ? { "aria-busy": true }
          : { role: "status", "aria-label": workingLabel(shown.label) })}
        status={shown.word}
        loader={shown.loader}
        text={text}
        avatar={avatar(true)}
      >
        {(written) => <AgentMarkdown>{written}</AgentMarkdown>}
      </BubbleLive>
      <div className="mt-ds-6 flex justify-center gap-ds-2">
        <Button size="sm" variant="secondary" onClick={() => setFace(THINKING)}>
          Approve
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setFace(WORKING)}>
          Run a tool
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setText(REPLY[1] ?? "")}>
          Reply
        </Button>
      </div>
    </Column>
  );
}

/** Every frame's words in the row for `ms`. */
async function wordsFor(root: HTMLElement, ms: number) {
  const seen = new Set<string>();
  const until = performance.now() + ms;
  while (performance.now() < until) {
    await frame();
    for (const words of root.querySelectorAll("[data-status-words], [data-status-leaving]"))
      seen.add(words.textContent ?? "");
  }
  return seen;
}

/**
 * You approve and the reply follows: the row keeps "Waiting" and its still dots while the turn
 * only thinks, and Waiting leaves at once when the reply's first words arrive. Thinking never
 * flickers between them.
 */
export const ApproveThenReply: Story = {
  render: () => <AfterApproval />,
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>("[data-bubble-row='bot']");
    if (!row) throw new Error("The working row");
    await expect(row.querySelector("[data-status-words]")?.textContent).toBe("Waiting");
    press(canvasElement, "Approve");
    const held = await wordsFor(row, 300);
    await expect([...held]).toEqual(["Waiting"]);
    await expect(row.querySelector("[data-loader]")?.getAttribute("data-loader")).toBe("still");
    press(canvasElement, "Reply");
    await frame();
    await expect(row.querySelector("[data-status-words], [data-status-leaving]")).toBeNull();
    await expect(row.querySelector("[data-live-bubble]")).not.toBeNull();
  },
};

/** You approve and a tool runs next: its word takes Waiting's place, with no Thinking between. */
export const ApproveThenTool: Story = {
  render: () => <AfterApproval />,
  play: async ({ canvasElement }) => {
    const row = canvasElement.querySelector<HTMLElement>("[data-bubble-row='bot']");
    if (!row) throw new Error("The working row");
    press(canvasElement, "Approve");
    const before = await wordsFor(row, 200);
    press(canvasElement, "Run a tool");
    const after = await wordsFor(row, 500);
    await expect([...before, ...after].includes("Thinking")).toBe(false);
    await waitFor(
      () => expect(row.querySelector("[data-status-words]")?.textContent).toBe("Working"),
      { timeout: 4000 },
    );
  },
};
