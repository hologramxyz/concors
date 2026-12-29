import { createdHere, rememberGreeting } from "./greeting-memory";
import { useEffect, useState } from "react";
import type { TeamRoomView, TeamView } from "@concors/api-client";
import { BotAvatar } from "./avatars";
import { BotBubble, BubbleRow } from "./bot-bubbles";
import { introduction, sharedBot } from "./external-provider";

type Bot = TeamView["bots"][number];
const examples: Record<string, [string, string]> = {
  "Software engineer": [
    "I can build features, track down bugs, and write tests for the fix.",
    "What are you building? Send me a ticket or paste an error to get started.",
  ],
  "Code reviewer": [
    "I can review a change for bugs, regressions, and missing tests.",
    "Which pull request or diff should I look at first?",
  ],
  "Product designer": [
    "I can walk through a flow and suggest changes to the layout, interactions, and copy.",
    "What should someone be able to do on the screen you’re working on?",
  ],
  Writer: [
    "I can turn rough notes into a draft, a launch announcement, or release notes.",
    "What are we writing, and who’s going to read it?",
  ],
  Researcher: [
    "I can compare options, check claims, and bring back sources.",
    "What question are you trying to answer?",
  ],
};
function greeting(bot: Bot, status: TeamRoomView["external"], lender?: string) {
  const hello = "Hi, I’m " + bot.name + ".";
  if (bot.externalProvider)
    return [hello, introduction(bot.externalProvider, status, lender, sharedBot(bot))];
  return [
    hello,
    ...((Object.hasOwn(examples, bot.role) ? examples[bot.role] : undefined) ?? [
      "Tell me what you’d like me to do and how you’d like me to work.",
      "What should we start with?",
    ]),
  ];
}

export function BotGreeting({
  bot,
  empty,
  status,
  lender,
}: {
  bot: Bot;
  empty: boolean;
  status?: TeamRoomView["external"];
  /** The owner's name, when the reader is a teammate a connected bot is shared with. */
  lender?: string;
}) {
  const [show] = useState(() => empty || createdHere(bot.id));
  useEffect(() => {
    if (show) rememberGreeting(bot.id);
  }, [show, bot.id]);
  if (!show) return null;
  const lines = greeting(bot, status, lender);
  return (
    <article
      aria-label={bot.name + " introduction"}
      data-bot-greeting=""
      className="selectable mb-ds-4"
    >
      {lines.map((line, i) => (
        <BubbleRow
          key={i}
          still
          side="bot"
          first={i === 0}
          last={i === lines.length - 1}
          className={i === 0 ? "mt-0" : undefined}
          avatar={<BotAvatar name={bot.name} appearance={bot.appearance} size={24} />}
          bubble={<BotBubble>{line}</BotBubble>}
        />
      ))}
    </article>
  );
}
