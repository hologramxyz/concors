import type { ReactNode } from "react";
import { ProviderIcon } from "@/agents/provider-icon";
import { useAgentModelSelection } from "@/agents/use-model-selection";
import type { AgentBot } from "./agent-bots";

const noSelect = () => undefined;

/** A thing said of a bot in one quiet line, after its icon. */
export function BotFact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="flex max-w-full min-w-0 items-center gap-ds-1">
      {icon}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** The model a bot on a machine answers with, named as its chat names it; asks the machine nothing. */
export function AgentBotModel({ agent }: { agent: AgentBot }) {
  const { selection } = useAgentModelSelection(agent, noSelect, false);
  if (!selection.value) return null;
  return (
    <BotFact icon={<ProviderIcon provider={agent.provider} size={12} />}>{selection.label}</BotFact>
  );
}
