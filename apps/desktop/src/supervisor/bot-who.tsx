import { ChevronRight } from "lucide-react";
import type { SupervisorHandoff, WorkspaceSnapshot } from "@concors/protocol";
import { BotCharacterMark } from "./bot-character-mark";
import { botName } from "./pane";

/**
 * Whose work an item is, as a Kanban card's first line says it: the owning bot's character and
 * name or, for a hand-off, the asking bot, then the bot it asked. Each bot's own character, still,
 * at 16px; the original Supervisor's avatar.
 */
export function BotWho({
  workspace,
  owner,
  handoff,
}: {
  workspace: WorkspaceSnapshot | null;
  /** The owning Supervisor's container ID. */
  owner: string;
  handoff?: SupervisorHandoff | undefined;
}) {
  const one = (id: string) => (
    <>
      <BotCharacterMark workspace={workspace} botId={id} size={16} />
      <span className="min-w-0 truncate">{botName(workspace, id)}</span>
    </>
  );
  return handoff ? (
    <>
      {one(handoff.askerId)}
      <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
      {one(handoff.askedId)}
    </>
  ) : (
    one(owner)
  );
}
