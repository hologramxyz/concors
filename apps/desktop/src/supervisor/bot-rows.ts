import { createContext } from "react";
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
} | null>(null);
