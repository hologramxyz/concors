import type { ReactNode } from "react";
import { attentionVars } from "./attention-colour";
import { useBotColor } from "./bot-color";

/**
 * Attention that belongs to a bot: the pills, counts and marks inside take its colour instead of
 * the yellow. With no bot they stay yellow, which is attention from the app.
 */
export function BotAttention({
  name,
  appearance,
  children,
}: {
  name: string | undefined;
  appearance?: Record<string, unknown> | null | undefined;
  children: ReactNode;
}) {
  const rgb = useBotColor(name, appearance);
  return (
    <span
      className="contents"
      data-bot-attention={rgb ? "" : undefined}
      style={rgb ? attentionVars(rgb) : undefined}
    >
      {children}
    </span>
  );
}
