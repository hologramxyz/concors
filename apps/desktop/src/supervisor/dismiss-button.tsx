import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { SNOOZE_CHOICES, type SnoozeChoice } from "./snooze";

/**
 * A Needs you item's "Dismiss": its main action puts the item away until its chat changes; the
 * menu beside it snoozes it until a time instead. Drawn as the app's other split button is.
 */
export function DismissButton({ onDismiss }: { onDismiss: (choice: SnoozeChoice) => void }) {
  return (
    <div data-needs-you-dismiss="" className="mr-auto flex shrink-0 items-stretch">
      <Button variant="outline" className="rounded-r-none" onClick={() => onDismiss("back")}>
        Dismiss
      </Button>
      <DropdownMenu>
        <SidebarTooltip place="above" content="Snooze">
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="-ml-px h-auto w-7 rounded-l-none"
              aria-label="Snooze"
            >
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
        </SidebarTooltip>
        <DropdownMenuContent align="start" className="w-52">
          {SNOOZE_CHOICES.map(({ choice, label }) => (
            <DropdownMenuItem key={choice} onSelect={() => onDismiss(choice)}>
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
