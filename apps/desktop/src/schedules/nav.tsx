import { Clock } from "lucide-react";
import { cn } from "cn";
import { NAV_ROW } from "@/components/ui/nav-row";
export function SchedulesNav({
  selected,
  compact = false,
  onClick,
  onIntent,
}: {
  selected: boolean;
  compact?: boolean;
  onClick: () => void;
  onIntent?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={onIntent}
      onPointerDown={onIntent}
      onFocus={onIntent}
      aria-label="Schedules"
      aria-current={selected ? "page" : undefined}
      className={cn(
        NAV_ROW,
        "w-full",
        selected ? "ds-row-selected" : "text-muted-foreground hover:bg-sidebar-row-hover",
        compact && "sidebar-rail-control justify-center px-0",
      )}
    >
      <Clock className="size-ds-icon-sm shrink-0" aria-hidden="true" />
      {!compact && <span className="flex-1 text-left">Schedules</span>}
    </button>
  );
}
