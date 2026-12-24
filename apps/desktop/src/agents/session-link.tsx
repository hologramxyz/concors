import { useContext, type ReactNode } from "react";
import { AgentStartedContext, useAgents } from "./context";

/**
 * Opens a chat on this machine. Chats are private to the machine they run on, so for one that is
 * not here, such as a teammate's, it shows `fallback` instead of a link that leads nowhere.
 */
export function SessionLink({
  id,
  children,
  fallback = null,
}: {
  id: string;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const open = useContext(AgentStartedContext);
  const here = useAgents().some((agent) => agent.id === id);
  if (!open || !here) return fallback;
  return (
    <button
      type="button"
      onClick={() => open(id)}
      className="cursor-pointer rounded-ds-sm text-[var(--link)] underline decoration-[var(--link)]/40 underline-offset-2 outline-none hover:decoration-[var(--link)] focus-visible:ring-1 focus-visible:ring-focus"
    >
      {children}
    </button>
  );
}
