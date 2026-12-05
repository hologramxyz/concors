import { createContext, type ReactNode } from "react";
import type { AgentItem } from "@concors/protocol";

/** What sits just above a chat's reply box while it is empty: the Supervisor's quick action pills. */
export const ComposerAccessoryContext = createContext<ReactNode>(null);

/** Sends a message as the person would from the reply box, for what sits above it. */
export const ComposerSendContext = createContext<((text: string) => void) | null>(null);

/**
 * The one message the person is likely to send next, shown in the empty reply box instead of its
 * prompt: Tab fills it in, Escape dismisses it, typing replaces it (the Supervisor's popup only).
 */
export const ComposerSuggestionContext = createContext<{
  text: string;
  dismiss: () => void;
} | null>(null);

/** Hears the chat's loaded items as they change: what the Supervisor's pills are worked out from. */
export const ChatItemsListener = createContext<((items: readonly AgentItem[]) => void) | null>(
  null,
);
