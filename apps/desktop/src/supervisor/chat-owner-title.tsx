import { useContext } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { BotCharacterMark } from "./bot-character-mark";
import { OpenBotContext } from "./chat-owner";

/**
 * Beside a workspace chat's title: the bot that owns it, still, by name, opening that bot's page.
 * The original Supervisor for the chats it owns.
 */
export function ChatOwnerTitle({
  workspace,
  owner,
}: {
  workspace: WorkspaceSnapshot | null;
  owner: { name: string; botId: string | null };
}) {
  const openBot = useContext(OpenBotContext);
  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      data-chat-owner-title={owner.name}
      aria-label={`Open ${owner.name}`}
      disabled={!openBot}
      onClick={() => openBot?.(owner.botId)}
      className="shrink-0 gap-1.5 text-muted-foreground"
    >
      <BotCharacterMark workspace={workspace} botId={owner.botId} size={16} />
      <span className="max-w-32 truncate">{owner.name}</span>
    </Button>
  );
}
