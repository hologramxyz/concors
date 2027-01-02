import { ChevronRight, Cloud, Compass, Smartphone } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { SidebarItem } from "./ui/sidebar-item";
import { BotAvatar } from "@/team/avatars";
import type { AddBotAction } from "@/team/bot-connect";
import { DiscoveryItems, type AccountMenu } from "./account-menu";
import { MobileAppDialog } from "./mobile-app";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "./ui/dropdown-menu";

export function ExploreConcors({
  canSetup,
  addBot,
  onMachines,
  guest,
}: {
  canSetup: boolean;
  addBot: AddBotAction | null;
  onMachines: () => void;
  guest: { whatsNew: React.ComponentProps<typeof AccountMenu>["whatsNew"] } | undefined;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const openingNews = useRef(false);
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
        <DropdownMenuTrigger asChild ref={trigger}>
          <SidebarItem
            data-whats-new-account={guest?.whatsNew ? "" : undefined}
            icon={<Compass aria-hidden className="size-ds-icon-sm" />}
            label="Explore Concors"
            className="data-open:bg-sidebar-accent"
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          className="w-[310px] max-w-[calc(100vw-16px)] p-ds-2"
          onCloseAutoFocus={(event) => {
            if (phone || openingNews.current) event.preventDefault();
            openingNews.current = false;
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
          {guest && (
            <>
              <DropdownMenuSeparator />
              <DiscoveryItems
                canSetup={canSetup}
                {...guest}
                onOpenNews={() => {
                  openingNews.current = true;
                  guest.whatsNew?.open(trigger.current);
                }}
              />
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <MobileAppDialog open={phone} onOpenChange={setPhone} returnFocus={trigger} />
    </>
  );
}
