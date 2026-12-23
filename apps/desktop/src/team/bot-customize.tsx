import type { ReactNode } from "react";
import { Palette } from "lucide-react";
import { cn } from "cn";

/**
 * A bot's avatar as the way into Customize character, for its owner only, as in bot settings on
 * main: the palette badge on its edge says so, drawn at full contrast because it is the only sign.
 * `small` is the chat header's 24px avatar; otherwise the large avatar at the top of the chat.
 */
export function CustomizeAvatar({
  small = false,
  onClick,
  children,
}: {
  small?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label="Customize character"
      onClick={onClick}
      className={cn(
        "relative shrink-0 rounded-ds-lg outline-none focus-visible:ring-1 focus-visible:ring-focus",
        small ? "rounded-ds-sm p-ds-1 hover:bg-fill-hover" : "-m-ds-1 p-ds-1",
      )}
    >
      {children}
      <span
        aria-hidden="true"
        className={cn(
          "absolute flex items-center justify-center rounded-full border border-border-default bg-surface-raised text-fg-primary shadow-(--ds-shadow-floating)",
          small ? "right-0 bottom-0 size-ds-4" : "right-ds-1 bottom-ds-1 size-ds-5",
        )}
      >
        <Palette className={small ? "size-ds-icon-xs" : "size-ds-icon-sm"} />
      </span>
    </button>
  );
}
