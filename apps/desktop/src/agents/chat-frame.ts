import { createContext } from "react";

/**
 * Where a chat is drawn. The Supervisor's quick chat over Overview is a small popup on the popover
 * surface: its messages and composer keep even edges to the popup's own (the header's logo sets the
 * left one), its replies are read at the body size, and the message list opens from a button in its
 * header (`messageList`, where that button goes) rather than one floating over the messages. The
 * phone's Supervisor sheet puts that button in its header too.
 */
export const ChatFrameContext = createContext<{
  popup: boolean;
  messageList: HTMLElement | null;
  /**
   * The Supervisor's page in the main area: as its popup was, but on the page's own surface, with no
   * scroll bar, and its composer asks with these words while nothing else fills it.
   */
  page?: { placeholder: string } | undefined;
}>({
  popup: false,
  messageList: null,
});
