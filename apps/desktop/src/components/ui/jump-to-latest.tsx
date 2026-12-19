import { useState } from "react";
import { ArrowDown } from "lucide-react";
import { cn } from "cn";
import { Button } from "./button";

/**
 * The way back to the end of a chat that has been scrolled up: one glass pill, centred on the chat's
 * column, 16 above its composer, the same in every chat. It goes in the area that scrolls, over its
 * faded foot, so showing it never moves what is being read. It fades in and out.
 */
export function JumpToLatest({
  show,
  label = "Jump to latest",
  fresh = false,
  room,
  onClick,
}: {
  show: boolean;
  label?: string;
  /** Something new is below: the primary button. */
  fresh?: boolean;
  /** The height of what is always between the chat and its composer (a channel's typing line). */
  room?: string | undefined;
  onClick: () => void;
}) {
  const [there, setThere] = useState(show);
  // What it last said stays while it goes.
  const [said, setSaid] = useState({ label, fresh });
  if (show && !there) setThere(true);
  if (show && (said.label !== label || said.fresh !== fresh)) setSaid({ label, fresh });
  if (!there) return null;
  return (
    <div
      data-chat-latest=""
      inert={!show}
      className="pointer-events-none absolute inset-x-0 bottom-ds-4 z-10 flex justify-center px-ds-4"
      style={room ? { bottom: `calc(var(--ds-space-4) - ${room})` } : undefined}
    >
      <Button
        variant={said.fresh ? "default" : "ghost"}
        className={cn(
          show
            ? "pointer-events-auto animate-in duration-(--ds-motion-duration-quick) ease-ds-out fade-in-0"
            : "animate-out duration-(--ds-motion-duration-quick) ease-ds-in fade-out-0 fill-mode-forwards",
          // The glass's rim takes the place of the button's own unseen border.
          said.fresh
            ? "shadow-(--ds-shadow-floating)"
            : "border-(length:--ds-glass-rim-width) ds-glass [background-clip:border-area,border-box] hover:bg-raised-opaque",
        )}
        onAnimationEnd={() => {
          if (!show) setThere(false);
        }}
        onClick={onClick}
      >
        <ArrowDown className="size-ds-icon-xs" />
        {said.label}
      </Button>
    </div>
  );
}
