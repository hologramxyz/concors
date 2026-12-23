import { ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * A bot chat's two sizes, one control: the floating chat's header expands it to the full chat, and
 * the full chat's header collapses it back to floating. The same icon pair, size and place (the
 * end of the header's controls) in both.
 */
export function ChatSizeButton({
  to,
  onClick,
  className,
}: {
  to: "full" | "floating";
  onClick: () => void;
  className?: string;
}) {
  const label = to === "full" ? "Expand" : "Collapse";
  const Icon = to === "full" ? ChevronsUpDown : ChevronsDownUp;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          className={cn("pointer-coarse:size-(--ds-size-touch)", className)}
          onClick={onClick}
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
