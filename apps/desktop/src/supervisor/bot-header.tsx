import type { RefObject } from "react";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { Badge } from "@/components/ui/badge";
import { BotIcon } from "./bot-icon";
import { botShape } from "./bot-shapes";
import { needsYouLine } from "./needs-you-rows";

/**
 * A Supervisor's mark and name, centred over its chat, with what waits on the person under them.
 */
export function BotHeader({
  workspace,
  botId,
  count,
  open,
  onPress,
  anchor,
}: {
  workspace: WorkspaceSnapshot | null;
  botId: string | null;
  count: number;
  open: boolean;
  /** Absent when there is no card to open: nothing waits, or on a phone. */
  onPress: (() => void) | undefined;
  anchor: RefObject<HTMLElement | null>;
}) {
  const name = (botId && workspace?.bots?.find((bot) => bot.id === botId)?.name) || "Supervisor";
  const content = (
    <>
      <span className="flex max-w-full min-w-0 items-center gap-2">
        <BotIcon
          shape={botShape(workspace, botId)}
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <Badge variant="outline" className="min-w-0 bg-background">
          <span className="truncate">{name}</span>
        </Badge>
      </span>
      {count > 0 && (
        <span data-bot-needs-you="" className="text-xs text-destructive tabular-nums">
          {needsYouLine(count)}
        </span>
      )}
    </>
  );
  const layout = "flex max-w-full min-w-0 flex-col items-center gap-1 rounded-md px-2 py-1";
  return (
    <div className="flex shrink-0 justify-center px-4 pt-3 pb-1">
      {onPress ? (
        <button
          ref={anchor as RefObject<HTMLButtonElement>}
          type="button"
          data-bot-header=""
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={count ? `${name}, ${needsYouLine(count)}` : name}
          onClick={onPress}
          className={`${layout} outline-none focus-visible:ring-2 focus-visible:ring-ring`}
        >
          {content}
        </button>
      ) : (
        <div ref={anchor as RefObject<HTMLDivElement>} data-bot-header="" className={layout}>
          {content}
        </div>
      )}
    </div>
  );
}
