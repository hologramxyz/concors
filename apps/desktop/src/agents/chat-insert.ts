import { useEffect, useEffectEvent, useRef, type RefObject } from "react";

type Insert = (directory: string, paths: readonly string[]) => void;
interface Chat {
  projectId: string;
  insert: Insert;
  /** When the person was last in it, which is the chat they mean. */
  used: number;
}
const chats = new Set<Chat>();
let uses = 0;

/** The message box "Add to chat" writes into: the one last used in this project, if any is open. */
export function chatToInsertInto(projectId: string): Insert | null {
  let latest: Chat | null = null;
  for (const chat of chats)
    if (chat.projectId === projectId && (!latest || chat.used > latest.used)) latest = chat;
  return latest?.insert ?? null;
}

/** Offers a composer to the file tree, also while a file tab covers it. */
export function useChatInsert(
  form: RefObject<HTMLElement | null>,
  projectId: string,
  visible: boolean,
  enabled: boolean,
  insert: Insert,
) {
  const latest = useEffectEvent(insert);
  const used = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    if (visible) used.current = ++uses;
    const chat: Chat = {
      projectId,
      // Kept while a file tab covers the chat, or it would no longer be the one last used.
      used: used.current,
      insert: (directory, paths) => latest(directory, paths),
    };
    chats.add(chat);
    const element = form.current;
    const use = () => (used.current = chat.used = ++uses);
    element?.addEventListener("focusin", use);
    return () => {
      chats.delete(chat);
      element?.removeEventListener("focusin", use);
    };
  }, [form, projectId, visible, enabled]);
}
