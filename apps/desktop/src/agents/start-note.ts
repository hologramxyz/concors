import { createContext } from "react";

/** A line under the start screen's heading, which a bot's page sets to the bot's role. */
export const ChatStartNoteContext = createContext<string | undefined>(undefined);
