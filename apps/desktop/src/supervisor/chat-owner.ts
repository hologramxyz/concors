import { createContext } from "react";
import type { BotShape } from "./bot-shapes";

/** The Supervisor each chat belongs to, by session ID, for the icon on its sidebar row. */
export const ChatOwnerContext = createContext<
  ReadonlyMap<
    string,
    { shape: BotShape; name: string; /** Null for the original. */ botId: string | null }
  >
>(new Map());

/** Opens a bot's page from a workspace chat's owner; null is the original Supervisor's. */
export const OpenBotContext = createContext<((botId: string | null) => void) | null>(null);
