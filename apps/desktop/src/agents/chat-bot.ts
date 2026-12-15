import { createContext, type ReactNode } from "react";

/** The bot a conversation is with: bubble chat, as a team bot's conversation has. */
export interface ChatBot {
  /** Its 24px avatar, beside the last bubble of each of its groups. */
  avatar: (working: boolean) => ReactNode;
  /** Its colour, for your own messages. */
  tint: [number, number, number] | null;
}
export const ChatBotContext = createContext<ChatBot | null>(null);
