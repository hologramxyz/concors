import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * A bot's avatar as the way into its settings, for its owner only: the pointer and the task card's
 * hover ring say it can be pressed. `small` is the floating chat header's 24px avatar; otherwise
 * the large avatar at the top of the full chat.
 */
export function BotAvatarButton({
  name,
  small = false,
  onClick,
  children,
}: {
  name: string;
  small?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={`@${name} settings`}
      title="Bot settings"
      onClick={onClick}
      className={cn(
        "relative shrink-0 cursor-pointer p-ds-1 outline-none hover:ring-1 hover:ring-border-default focus-visible:ring-1 focus-visible:ring-focus",
        small ? "rounded-ds-sm" : "-m-ds-1 rounded-ds-lg",
      )}
    >
      {children}
    </button>
  );
}
