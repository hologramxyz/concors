import { createContext } from "react";

/**
 * Where a chat is drawn. The Supervisor's quick chat over Overview is a small popup on the popover
 * surface: its messages and composer keep even edges to the popup's own (the header's logo sets the
 * left one), its replies are read at the body size, and the message list opens from a button in its
 * header (`messageList`, where that button goes) rather than one floating over the messages. The
 * phone's Supervisor sheet puts that button in its header too.
 */
export const ChatFrameContext = createContext<{ popup: boolean; messageList: HTMLElement | null }>({
  popup: false,
  messageList: null,
});
