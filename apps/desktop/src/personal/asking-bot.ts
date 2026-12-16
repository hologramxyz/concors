import type { AgentInfo } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { useConversation } from "@/agents/conversation";

/** The personal bot that gave a session the work it now needs an answer for, if one did. */
export function useAskingBot(agent: AgentInfo): string | undefined {
  const agents = useAgents();
  const { items } = useConversation(agent.id);
  const prompt = items.findLast((item) => item.kind === "user" && item.turnId === agent.turnId);
  const from = prompt?.origin?.supervisorId;
  return from ? agents.find((other) => other.id === from)?.personalBot?.name : undefined;
}
