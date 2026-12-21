import type { AgentInfo } from "@concors/protocol";
import { AgentStatusIcon } from "@/agents/activity";
import { AGENT_STATUS } from "@/agents/context";
import type { AgentDot } from "@/agents/agent-status";
import type { JobChat } from "./job-model";

/** Pieces the job and fork mockups share. */

// The same one-line card as a bot's other cards (team/cards.tsx): a channel stays a conversation.
export const chip =
  "inline-flex min-h-[28px] max-w-full min-w-0 items-center gap-ds-2 rounded-ds-pill bg-fill-control px-ds-3 text-sm text-fg-primary outline-none transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-active focus-visible:ring-1 focus-visible:ring-focus";

export function ChatIcon({ chat }: { chat: JobChat }) {
  const dot: AgentDot | undefined =
    chat.status === "needs_input" ? "attention" : chat.status === "failed" ? "failed" : undefined;
  const status = {
    provider: chat.provider,
    status: AGENT_STATUS[chat.status as AgentInfo["status"]],
    running: chat.status === "working" || chat.status === "starting",
    dot,
  };
  return <AgentStatusIcon agent={status} label={`${chat.name}: ${status.status}`} />;
}
