import { createContext, type ReactNode } from "react";

/**
 * What the start screen shows in place of its heading: a bot's page sets it to the bot's welcome.
 */
export const ChatStartContext = createContext<ReactNode>(undefined);
