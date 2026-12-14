import { Webhook } from "lucide-react";
import { useContext } from "react";
import { WEBHOOK_TRIGGERS_CAPABILITY } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { cn } from "cn";
import { NAV_ROW } from "@/components/ui/nav-row";

export function WebhooksNav({
  selected,
  onClick,
  onIntent,
}: {
  selected: boolean;
  onClick: () => void;
  onIntent?: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  if (
    connection?.state.status !== "ready" ||
    !connection.state.daemon.capabilities?.includes(WEBHOOK_TRIGGERS_CAPABILITY)
  )
    return null;
  return (
    <button
      type="button"
      aria-label="Webhooks"
      aria-current={selected ? "page" : undefined}
      onClick={onClick}
      onPointerEnter={onIntent}
      onPointerDown={onIntent}
      onFocus={onIntent}
      className={cn(
        NAV_ROW,
        "w-full",
        selected ? "ds-row-selected" : "text-muted-foreground hover:bg-sidebar-row-hover",
      )}
    >
      <Webhook className="size-ds-icon-sm shrink-0" aria-hidden="true" />
      <span>Webhooks</span>
    </button>
  );
}
