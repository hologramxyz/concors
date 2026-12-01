import { createContext } from "react";

/**
 * Room at the top of a chat's timeline for something floating over it (a bot's header), so the
 * first message is readable when scrolled to the top. In pixels; 0 when nothing floats there.
 */
export const ChatTopInsetContext = createContext(0);
