import type { ReactNode } from "react";
import { Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BotAvatar } from "./avatars";

/** How large a bot is at the top of its settings in Manage bots. */
const HEADER_AVATAR = 48;

/**
 * Whose settings a pane shows, the same over every tab and for every kind of bot. Beside the bot
 * list the pane's top right corner is under the dialog's Close button, so the row ends before it.
 */
export function BotHeader({
  bot,
  working = false,
  onEdit,
}: {
  bot: { name: string; role?: string; appearance?: Record<string, unknown> | null | undefined };
  working?: boolean;
  /** Opens Edit bot, for whoever may edit it. */
  onEdit?: (() => void) | undefined;
}) {
  return (
    <header className="flex shrink-0 items-center gap-ds-3 px-ds-5 pt-ds-5 pb-ds-3 group-data-[pane=beside]/settings:pr-ds-12">
      <BotAvatar
        name={bot.name}
        appearance={bot.appearance}
        size={HEADER_AVATAR}
        animate
        working={working}
      />
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-lg font-medium">{bot.name}</h3>
        {bot.role && <p className="text-ui wrap-anywhere text-fg-secondary">{bot.role}</p>}
      </div>
      {onEdit && (
        <Button
          type="button"
          size="md"
          variant="secondary"
          className="shrink-0"
          aria-label="Edit bot"
          onClick={onEdit}
        >
          Edit
        </Button>
      )}
    </header>
  );
}

/**
 * A bot's avatar that opens its character, as in the empty chat's header. The badge sits on the
 * avatar's edge, so it is drawn at full contrast: it is the only way in.
 */
export function CustomizeAvatar({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label="Customize character"
      onClick={onClick}
      className="relative -m-ds-1 rounded-ds-lg p-ds-1 outline-none focus-visible:ring-1 focus-visible:ring-focus"
    >
      {children}
      <span
        aria-hidden="true"
        className="absolute right-ds-1 bottom-ds-1 flex size-ds-5 items-center justify-center rounded-full border border-border-default bg-surface-raised text-fg-primary shadow-(--ds-shadow-floating)"
      >
        <Palette className="size-ds-icon-sm" />
      </span>
    </button>
  );
}
