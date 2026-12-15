import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";

import { MessageCards } from "./cards";
import { AuthorAvatar, MentionText } from "./parts";
import { TeamContext } from "./state";
import { actions, ids, storyTeam, view } from "./story-fixtures";

const meta: Meta = { title: "Team/Message with bot cards" };
export default meta;
type Story = StoryObj;

const bot = { id: ids.bot, name: view.bots[0]?.name ?? "scout" };

/**
 * A bot's message in a channel, laid out as conversation.tsx draws it (Slack-like: a 36px avatar,
 * the name, a Bot tag and the time, then the text), with what its tools made as one-line cards:
 * a pull request, a preview and a note, then its work on your machine as quiet lines.
 */
function Message({ cards }: { cards: Parameters<typeof MessageCards>[0]["cards"] }) {
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div role="log" aria-label="Messages" className="w-[640px] bg-surface py-ds-3">
        <article className="selectable group/msg relative mt-ds-3 grid grid-cols-[36px_minmax(0,1fr)_auto] items-start gap-x-ds-2 rounded-ds-md px-ds-3 py-ds-1 transition-colors duration-(--ds-motion-duration-hover) hover:bg-fill-hover">
          <div className="col-start-1 flex justify-center pt-0.5">
            <AuthorAvatar
              author={{ kind: "bot", id: bot.id, name: bot.name, appearance: null }}
              size={36}
            />
          </div>
          <div className="min-w-0 flex-1">
            <header className="flex min-w-0 items-baseline gap-ds-2 text-ui leading-[20px]">
              <span className="truncate font-bold">@{bot.name}</span>
              <span className="rounded-ds-sm bg-fill-control px-ds-1 text-xs font-medium text-fg-secondary">
                Bot
              </span>
              <time className="shrink-0 text-xs text-fg-secondary">10:42</time>
            </header>
            <div data-team-text="" className="text-ui leading-[24px] break-words">
              <MentionText
                text={"I opened a pull request for the checklist and moved the task to review."}
                view={view}
              />
            </div>
            <MessageCards
              cards={cards}
              view={view}
              actions={actions}
              machine={ids.you}
              workspace={null}
              connection={null}
              onSettled={() => undefined}
            />
          </div>
        </article>
      </div>
    </TeamContext.Provider>
  );
}

export const WithCards: Story = {
  render: () => (
    <Message
      // Task cards are off while manual boards are (state.ts: manualBoardsEnabled).
      cards={[
        { kind: "pr", id: ids.pr },
        { kind: "artifact", id: ids.artifact },
        { kind: "artifact", id: ids.note },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const cards = canvasElement.querySelectorAll<HTMLElement>("[data-team-card]");
    await expect(cards.length).toBe(3);
    for (const card of cards) {
      const style = getComputedStyle(card);
      await expect(card.getBoundingClientRect().height).toBeGreaterThanOrEqual(28);
      await expect(style.borderTopWidth).toBe("0px");
      await expect(parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(14);
    }
  },
};

/** The bot's work on your machine: one Work line each, done in the success colour, with no "·". */
export const WorkLines: Story = {
  render: () => (
    <Message
      cards={[
        { kind: "task", id: ids.task1 },
        { kind: "action", id: ids.actionDone },
        { kind: "action", id: ids.actionAway },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const lines = canvasElement.querySelectorAll<HTMLElement>("[data-team-action]");
    await expect(lines.length).toBe(2);
    // Done in the success text colour.
    await expect(lines[0]?.querySelector('[data-work-state="success"]')?.textContent).toBe("Done");
    // Waiting for approval needs you: a yellow pill with ink text; nothing else on the line is yellow.
    const waiting = lines[1]?.querySelector<HTMLElement>(".bg-attention");
    await expect(waiting?.textContent).toBe("Waiting for approval");
    await expect(lines[1]?.querySelectorAll(".bg-attention").length).toBe(1);
    await expect(canvasElement.textContent).not.toContain("·");
  },
};
