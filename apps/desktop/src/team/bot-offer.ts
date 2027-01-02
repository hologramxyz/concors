/**
 * What the bot button offers after a chat's reply: the next step the agent itself proposed, done by
 * a bot made in one click. Nothing here calls a model or reads a transcript: the sentence and the
 * first job come from the chat's saved brief, and without a proposed step there is no offer.
 */
import { DEFAULT_APPEARANCE } from "@concors/supervisor-character";
import type { AgentInfo, SupervisorBrief } from "@concors/protocol";
import { freeBotName, inferBotProfile } from "./bot-profile";

export interface BotOffer {
  /** Which reply the offer is about, so a new turn brings a new one. */
  key: string;
  sentence: string;
  job: string;
}

/** "Check the blue button’s contrast." reads "I can check the blue button’s contrast for you." */
export function offerSentence(label: string) {
  const step = label.trim().replace(/[.!?…\s]+$/, "");
  // "PR" and "API" keep their capitals; "Fix" does not.
  const lower = /^[A-Z][a-z’' ]/.test(step) ? step.charAt(0).toLowerCase() + step.slice(1) : step;
  return `I can ${lower} for you.`;
}

/**
 * The first message to the new bot. It names the chat, so the bot reads it with its own tools
 * rather than working from one line, and says where to report.
 */
export function firstJob(reply: string, chat: { name: string; project: string }) {
  const where = chat.project ? `“${chat.name}” in ${chat.project}` : `“${chat.name}”`;
  return `${reply.trim()}\n\nThis follows up on my chat ${where}. Read that chat first, do the work in its project, and tell me here when it is done.`;
}

/** The offer for a chat whose latest turn finished with a proposed next step, or none. */
export function botOffer(
  agent: AgentInfo | undefined,
  brief: SupervisorBrief | undefined,
  project: string,
): BotOffer | null {
  if (!agent || agent.status !== "done" || !agent.turnId || agent.personalBot || agent.supervisor)
    return null;
  if (brief?.sessionId !== agent.id || brief.turnId !== agent.turnId) return null;
  const step =
    brief.nextSteps?.find(({ id }) => id === brief.recommendedStepId) ?? brief.nextSteps?.[0];
  if (!step) return null;
  return {
    key: agent.id + ":" + agent.turnId,
    sentence: offerSentence(step.label),
    job: firstJob(step.reply, { name: agent.name, project }),
  };
}

/** The bot one click makes: the dialog's own default, the Engineer template, as it looks there. */
export function offeredBot(taken: readonly string[]) {
  return {
    name: freeBotName("engineer", taken),
    ...inferBotProfile("Engineer"),
    appearance: { ...DEFAULT_APPEARANCE, body: "bear", palette: "yellow", face: "face-04" },
  };
}

// Closed once, the offer stays closed: only that it was closed is kept, per person.
const closedKey = (user: string | null | undefined) =>
  "concors:bot-offer:closed:" + (user ?? "local");
export function offerClosed(user: string | null | undefined) {
  try {
    return localStorage.getItem(closedKey(user)) === "1";
  } catch {
    return false;
  }
}
export function closeOffer(user: string | null | undefined) {
  try {
    localStorage.setItem(closedKey(user), "1");
  } catch {
    /* It is closed for this visit all the same. */
  }
}
