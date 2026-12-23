import { Maximize2, Minimize2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A bot chat's two sizes, one control: the floating chat's header expands it to the full chat, and
 * the full chat's title bar collapses it back to floating. The same icon pair and place (the end of
 * the row's controls) in both, at the size of that row's other icon buttons.
 */
export function ChatSizeButton({
  to,
  size = "icon",
  onClick,
  className,
}: {
  to: "full" | "floating";
  size?: "icon" | "icon-sm";
  onClick: () => void;
  className?: string;
}) {
  const label = to === "full" ? "Expand" : "Collapse";
  const Icon = to === "full" ? Maximize2 : Minimize2;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size={size}
          aria-label={label}
          className={cn(size === "icon" && "pointer-coarse:size-(--ds-size-touch)", className)}
          onClick={onClick}
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
