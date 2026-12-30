import { useState } from "react";
import { Lock } from "lucide-react";
import { cn } from "cn";
import { BotDot } from "./bot-directory";
import { BotFact } from "./bot-fact";
import type { ChatEntry } from "./bot-roster";
import { EditBotButton } from "./rename-bot";
import { taskCardClass } from "./task-card-class";

/**
 * A bot on the Manage bots page: what it is, not what it last said. The card opens its chat; the
 * pencil, there on hover and focus, is the one its chat's header has. Pointed at, or reached with the
 * keyboard, the bot looks up once, as it does on the rail (TeamBotCharacterMark's glance).
 */
export function BotCard({
  entry,
  busy,
  onlyMe,
  onOpen,
  onEdit,
}: {
  entry: ChatEntry;
  busy: boolean;
  /** Says only this person can use it. */
  onlyMe: boolean;
  onOpen: () => void;
  /** Its settings, for whoever may change them. */
  onEdit?: (() => void) | undefined;
}) {
  const [glance, setGlance] = useState(0);
  const look = () => setGlance((count) => count + 1);
  const news = entry.needsYou ? "Needs you" : entry.unread ? "Unread" : undefined;
  const edit = entry.rename ?? (onEdit && <EditBotButton onClick={onEdit} />);
  return (
    <li
      data-bot-card={entry.name}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") look();
      }}
      onFocus={(event) => {
        // From outside the card, not from its name to its pencil.
        if (
          !event.currentTarget.contains(event.relatedTarget) &&
          event.target.matches(":focus-visible")
        )
          look();
      }}
      className={cn(taskCardClass({ list: false }), "group/bot flex flex-col p-ds-4")}
    >
      {/* The face has 8 clear around it in its box, so it lines up with the text without them. */}
      <div className="-m-ds-2 flex">{entry.face(72, glance)}</div>
      <h4 className="mt-ds-5 flex min-w-0 text-ui font-medium">
        {/* The whole card is its target. */}
        <button
          type="button"
          disabled={busy}
          aria-description={news}
          onClick={onOpen}
          className="min-w-0 truncate text-left outline-none after:absolute after:inset-0 after:rounded-ds-md focus-visible:after:ring-1 focus-visible:after:ring-focus"
        >
          {entry.name}
        </button>
      </h4>
      {entry.job && (
        <p className="mt-ds-1 line-clamp-2 text-xs wrap-anywhere text-fg-secondary">{entry.job}</p>
      )}
      {/* One line: the model has what the rest leaves, so it is cut first, then where it runs. Under
          a job it sits at the card's foot, level with the others in its row. */}
      <div
        className={cn(
          "flex gap-ds-3 pt-ds-3 text-xs whitespace-nowrap text-fg-secondary",
          entry.job && "mt-auto",
        )}
      >
        <span className="flex max-w-max min-w-ds-icon-xs flex-1 overflow-hidden empty:hidden">
          {entry.model}
        </span>
        {entry.runs && <BotFact icon={entry.runs.icon}>{entry.runs.label}</BotFact>}
        {onlyMe && (
          <span className="flex shrink-0">
            <BotFact icon={<Lock className="size-ds-icon-xs shrink-0" />}>Only me</BotFact>
          </span>
        )}
      </div>
      {edit && (
        <div className="absolute top-ds-3 right-ds-3 flex opacity-0 transition-opacity group-focus-within/bot:opacity-100 group-hover/bot:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
          {edit}
        </div>
      )}
      {news && <BotDot needsYou={entry.needsYou} place="top-ds-2 right-ds-2" />}
    </li>
  );
}
