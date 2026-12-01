import { ChevronRight } from "lucide-react";
import type { SupervisorHandoff, WorkspaceSnapshot } from "@concors/protocol";
import { BotIcon } from "./bot-icon";
import { botShape } from "./bot-shapes";
import { botName } from "./pane";

/**
 * Whose work an item is, as a Kanban card's first line says it: the owning bot's avatar and name
 * or, for a hand-off, the asking bot, then the bot it asked. Avatars at 16px, where every shape
 * reads with its eyes.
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
      <BotIcon
        shape={botShape(workspace, id === workspace?.supervisor?.id ? null : id)}
        data-board-avatar=""
        className="size-[16px] shrink-0"
        aria-hidden="true"
      />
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
