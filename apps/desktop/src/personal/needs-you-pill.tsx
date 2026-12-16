import type { AgentInfo } from "@concors/protocol";
import { BotAttention } from "@/team/bot-attention";
import { useAskingBot } from "./asking-bot";

/** The attention pill of a chat that waits for the person, the same on its card and in its popup:
 * yellow, or the colour of the bot whose work it is. */
export function NeedsYouPill({ agent }: { agent: AgentInfo }) {
  return (
    <BotAttention name={useAskingBot(agent)}>
      <span
        data-needs-you-pill=""
        className="inline-flex h-ds-5 shrink-0 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium whitespace-nowrap text-on-attention"
      >
        Needs you
      </span>
    </BotAttention>
  );
}
