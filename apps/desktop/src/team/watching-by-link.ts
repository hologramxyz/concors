import { createContext } from "react";

/**
 * Set around a chat opened from a watch link (docs/watch-links.md), so the chat says why it has
 * no composer. The machine makes it read only either way.
 */
export const WatchingByLinkContext = createContext(false);
