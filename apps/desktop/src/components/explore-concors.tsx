import { ChevronRight, Cloud, Compass, Smartphone } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { BotAvatar } from "@/team/avatars";
import type { AddBotAction } from "@/team/bot-connect";
import { MobileAppDialog } from "./mobile-app";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export function ExploreConcors({
  compact = false,
  addBot,
  onMachines,
}: {
  compact?: boolean;
  addBot: AddBotAction | null;
  onMachines: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [phone, setPhone] = useState(false);
  const item = (icon: ReactNode, name: string, detail: string, open: () => void) => (
    <DropdownMenuItem aria-label={name} onSelect={() => open()} className="gap-ds-3 py-ds-3">
      <span className="grid size-(--ds-size-control-lg) shrink-0 place-items-center rounded-ds-md bg-fill-control">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-medium">{name}</span>
        <span className="block text-xs text-fg-secondary">{detail}</span>
      </span>
      <ChevronRight className="ml-auto size-ds-icon-sm text-fg-secondary" />
    </DropdownMenuItem>
  );
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          aria-label="Explore Concors"
          title="Explore Concors"
          className={`flex min-h-(--ds-size-control-lg) ${compact ? "shrink-0" : "min-w-0 flex-1"} cursor-pointer items-center gap-ds-2 rounded-ds-md px-ds-2 text-ui outline-none hover:bg-sidebar-accent focus-visible:ring-1 focus-visible:ring-focus data-open:bg-sidebar-accent`}
        >
          <Compass className="size-ds-icon-sm" />
          {!compact && <span>Explore</span>}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="w-[310px] max-w-[calc(100vw-16px)] p-ds-2"
          onCloseAutoFocus={(event) => {
            if (phone) event.preventDefault();
          }}
        >
          {addBot &&
            item(
              <BotAvatar name="bot" size={26} />,
              "Add a bot",
              addBot.connects
                ? "Create one or connect Devin or Grok Bot."
                : "Create a bot from a template.",
              addBot.open,
            )}
          {item(
            <Cloud className="size-ds-icon-lg" />,
            "Machines",
            "Keep tasks running in the cloud or use your own server.",
            onMachines,
          )}
          {item(
            <Smartphone className="size-ds-icon-lg" />,
            "Concors for iPhone",
            "Follow a task away from your desk.",
            () => setPhone(true),
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <MobileAppDialog open={phone} onOpenChange={setPhone} returnFocus={trigger} />
    </>
  );
}
