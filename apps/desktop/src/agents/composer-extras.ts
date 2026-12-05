import { createContext } from "react";
import type { AgentItem } from "@concors/protocol";

/**
 * The one message the person is likely to send next, shown in the empty reply box instead of its
 * prompt: Tab fills it in (a tap on a phone), Escape dismisses it, typing replaces it. Sent
 * unchanged once filled in, one with `act` does that instead of starting a turn (the Supervisor's
 * "Allow…" and "Decline…").
 */
export interface ComposerSuggestion {
  text: string;
  dismiss: () => void;
  /** Sends the words as the person's message and does what they say, by the app's fixed rules. */
  act?: (said: string) => Promise<void>;
}
export const ComposerSuggestionContext = createContext<ComposerSuggestion | null>(null);

/** Hears the chat's loaded items as they change: what the Supervisor's suggestion is worked out from. */
export const ChatItemsListener = createContext<((items: readonly AgentItem[]) => void) | null>(
  null,
);

/**
 * One button where send sits: stop while the agent works and the box is empty, send once it has
 * text. The phone's composer always does this; the Supervisor's popup asks for it.
 */
export const OneSendButtonContext = createContext(false);
