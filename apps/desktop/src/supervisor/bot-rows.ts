import { createContext } from "react";
import type { AgentInfo } from "@concors/protocol";
import type { BotShape } from "./bot-shapes";

/** The bot a notice's chat belongs to, in the original Supervisor's chat. */
export interface RowBot {
  botId: string;
  name: string;
  shape: BotShape;
  /** The bot's own conversation, rather than a chat it owns. */
  own: boolean;
}

/**
 * Only on the original Supervisor's page: which notice rows are a bot's work, shown with the bot
 * in place of the workspace, and what their Needs you actions do there.
 */
export const BotRowsContext = createContext<{
  botOf: (sessionId: string) => RowBot | null;
  /** Opens the Needs you dialog on the session's waiting item, when it has one. */
  review: ((sessionId: string) => void) | undefined;
  /** Opens the bot's page with its message box ready for a question. */
  ask: (botId: string) => void;
  canAsk: boolean;
  /** Mentions a chat in this page's own message box, as the page's "Ask" does elsewhere. */
  askHere?: { label: string; onAsk: (agent: AgentInfo) => void; canAsk: boolean } | undefined;
} | null>(null);

/**
 * In a Supervisor's chat, each session's latest notice, by session ID: that one notice shows the
 * session as it is now (see `SessionRow`); earlier ones keep what they said.
 */
export const LatestNoticeContext = createContext<ReadonlyMap<string, string> | null>(null);

/**
 * Only on a bot's own page: what its work rows' actions do there, opening this page's Needs you
 * review and asking this bot.
 */
export const BotWorkContext = createContext<{
  review: ((sessionId: string) => void) | undefined;
  askHere: { label: string; onAsk: (agent: AgentInfo) => void; canAsk: boolean };
} | null>(null);
