import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { expect } from "storybook/test";

import { AgentMarkdown } from "@/agents/markdown";
import { OwnMessage } from "@/components/ui/own-message";
import { BotAvatar } from "./avatars";
import { BotBubble, BubbleRow, BubbleWorking } from "./bot-bubbles";
import { ownBubbleClass } from "./bubble-classes";
import { MessageCards } from "./cards";
import { TeamContext } from "./state";
import { actions, ids, storyTeam, view } from "./story-fixtures";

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
    <BubbleRow
      side="bot"
      first={first}
      last={last}
      at={at(minutes)}
      avatar={avatar()}
      bubble={
        <BotBubble>
          <AgentMarkdown>{children}</AgentMarkdown>
        </BotBubble>
      }
      below={below}
    />
  );
}

function Own({ first, minutes, children }: { first: boolean; minutes: number; children: string }) {
  return (
    <BubbleRow
      side="own"
      first={first}
      last
      at={at(minutes)}
      bubble={
        <OwnMessage tint={[255, 102, 178]} className={ownBubbleClass}>
          {children}
        </OwnMessage>
      }
    />
  );
}

const bubbles = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>("[data-bot-bubble], [data-own-bubble]"),
];
const gap = (a: HTMLElement, b: HTMLElement) =>
  Math.round(b.getBoundingClientRect().top - a.getBoundingClientRect().bottom);

/** One group: the time above the first bubble, 4 between bubbles, the avatar beside the last. */
export const OneGroup: Story = {
  render: () => (
    <Column>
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
    // One time, above the first bubble; one avatar, beside the last, bottom-aligned.
    await expect(canvasElement.querySelectorAll("time").length).toBe(1);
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
    // 16 between groups: the next group's time starts 16 below.
    const time = rows[1]?.querySelector("time");
    if (!time) throw new Error("A time above the group");
    await expect(gap(own, time)).toBe(16);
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

/** What a reply made, under its bubble: a task card and work lines, aligned with its left edge. */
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
              { kind: "task", id: ids.task1 },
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
        I made a task for it and read the pull request on your machine.
      </Bot>
    </Column>
  ),
  play: async ({ canvasElement }) => {
    const [bubble] = bubbles(canvasElement);
    const card = canvasElement.querySelector<HTMLElement>("[data-team-card]");
    const line = canvasElement.querySelector<HTMLElement>("[data-team-action]");
    if (!bubble || !card || !line) throw new Error("A bubble, a card and a work line");
    const left = bubble.getBoundingClientRect().left;
    await expect(Math.abs(card.getBoundingClientRect().left - left)).toBeLessThan(1);
    await expect(Math.abs(line.getBoundingClientRect().left - left)).toBeLessThan(1);
    await expect(card.getBoundingClientRect().top).toBeGreaterThan(
      bubble.getBoundingClientRect().bottom,
    );
  },
};

/** The live status: the bot working, its avatar in the avatar column under the last bubble. */
export const LiveStatus: Story = {
  render: () => (
    <Column>
      <Own first minutes={1}>
        Summarize the latest team notes
      </Own>
      <BubbleWorking role="status" aria-label="Agent is working" avatar={avatar(true)} />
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
  },
};
