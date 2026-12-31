import type { ReactNode } from "react";
import { Palette } from "lucide-react";
import { BotAvatar } from "./avatars";

/**
 * Whose settings a pane shows, the same over every tab and for every kind of bot. It is centred, as
 * at the top of the chat's Bot settings, so the name is well under the dialog's Close button.
 */
export function BotHeader({
  bot,
  working = false,
  onCustomize,
}: {
  bot: { name: string; appearance?: Record<string, unknown> | null | undefined };
  working?: boolean;
  /** Opens its character from the avatar, for whoever may change it. */
  onCustomize?: (() => void) | undefined;
}) {
  const avatar = (
    <BotAvatar
      name={bot.name}
      appearance={bot.appearance}
      size={72}
      // As large as a character is drawn in the same room, which it does not fill.
      markSize={56}
      animate
      working={working}
      // It sits on the line by its box, whatever is in it, so every bot's name is as far under it.
      className="contain-layout"
    />
  );
  return (
    <BotHeaderLayout name={bot.name}>
      {onCustomize ? (
        <CustomizeAvatar onClick={onCustomize}>{avatar}</CustomizeAvatar>
      ) : (
        // On a line of text, as in the button, so the tabs stay put from bot to bot.
        <div>{avatar}</div>
      )}
    </BotHeaderLayout>
  );
}

/** A bot's avatar over its name, centred: the header, and the preview in Customize character. */
export function BotHeaderLayout({ name, children }: { name: string; children: ReactNode }) {
  return (
    <header className="flex shrink-0 flex-col items-center gap-ds-2 p-ds-5 text-center">
      {children}
      <h3 className="max-w-full truncate text-lg font-medium">{name}</h3>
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
