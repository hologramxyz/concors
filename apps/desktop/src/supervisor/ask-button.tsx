import { MessageCircle } from "lucide-react";

/** "Ask Supervisor" or "Ask <bot>" at the right edge of a Needs you card or row. */
export function AskButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="mobile-hit-area pointer-events-auto ml-auto flex items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
    >
      <MessageCircle className="size-3.5" />
      <span className="[text-box:trim-both_cap_alphabetic]">{label}</span>
    </button>
  );
}
