import { ChevronRight, Cloud, Compass, Smartphone, Sparkles } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { closeExplore, useExplorePinned } from "@/setup/store";
import { SidebarCard, SidebarCardPlace } from "./ui/sidebar-card";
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

interface Shortcut {
  name: string;
  detail: string;
  icon: (size: "row" | "menu") => ReactNode;
  open: () => void;
  /** Opens the phone dialog, which gives focus back to this row when it closes. */
  phone?: true;
}

function shortcuts(
  addBot: AddBotAction | null,
  onMachines: () => void,
  onPhone: () => void,
): Shortcut[] {
  return [
    ...(addBot
      ? [
          {
            name: "Add a bot",
            detail: addBot.connects
              ? "Create one or connect Devin or Grok Bot."
              : "Create a bot from a template.",
            icon: (size: "row" | "menu") => (
              <BotAvatar name="bot" size={size === "menu" ? 26 : 14} />
            ),
            open: addBot.open,
          },
        ]
      : []),
    {
      name: "Machines",
      detail: "Keep tasks running in the cloud or use your own server.",
      icon: (size) => (
        <Cloud aria-hidden className={size === "menu" ? "size-ds-icon-lg" : "size-ds-icon-sm"} />
      ),
      open: onMachines,
    },
    {
      name: "Concors for iPhone",
      detail: "Follow a task away from your desk.",
      icon: (size) => (
        <Smartphone
          aria-hidden
          className={size === "menu" ? "size-ds-icon-lg" : "size-ds-icon-sm"}
        />
      ),
      open: onPhone,
      phone: true,
    },
  ];
}

/**
 * Explore Concors held open for someone new: the menu's shortcuts as a card in the sidebar's
 * stack, from first run until they close it. Closed, it is the Explore Concors row and its menu.
 */
export function ExploreCard({
  addBot,
  onMachines,
  whatsNew,
}: {
  addBot: AddBotAction | null;
  onMachines: () => void;
  /** For a guest, who has no account menu to find it in. */
  whatsNew?: React.ComponentProps<typeof AccountMenu>["whatsNew"];
}) {
  const pinned = useExplorePinned();
  const [phone, setPhone] = useState(false);
  const phoneRow = useRef<HTMLButtonElement>(null);
  const newsRow = useRef<HTMLButtonElement>(null);
  return (
    <>
      <SidebarCardPlace show={pinned}>
        <SidebarCard aria-label="Explore Concors" title="Explore Concors" onDismiss={closeExplore}>
          {/* The rows' own 8 of padding lines their icons up with the title. */}
          <div className="-mx-ds-2 mt-ds-1 -mb-ds-1">
            {shortcuts(addBot, onMachines, () => setPhone(true)).map((shortcut) => (
              <SidebarItem
                key={shortcut.name}
                ref={shortcut.phone ? phoneRow : undefined}
                icon={shortcut.icon("row")}
                label={shortcut.name}
                onClick={shortcut.open}
              />
            ))}
            {whatsNew && (
              <SidebarItem
                ref={newsRow}
                icon={<Sparkles aria-hidden className="size-ds-icon-sm" />}
                label="What’s new"
                onClick={() => whatsNew.open(newsRow.current)}
              />
            )}
          </div>
        </SidebarCard>
      </SidebarCardPlace>
      <MobileAppDialog open={phone} onOpenChange={setPhone} returnFocus={phoneRow} />
    </>
  );
}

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
  const pinned = useExplorePinned();
  const trigger = useRef<HTMLButtonElement>(null);
  const openingNews = useRef(false);
  const [phone, setPhone] = useState(false);
  // The card has these while it is open.
  if (pinned) return null;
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
          {shortcuts(addBot, onMachines, () => setPhone(true)).map((shortcut) => (
            <DropdownMenuItem
              key={shortcut.name}
              aria-label={shortcut.name}
              onSelect={() => shortcut.open()}
              className="gap-ds-3 py-ds-3"
            >
              <span className="grid size-(--ds-size-control-lg) shrink-0 place-items-center rounded-ds-md bg-fill-control">
                {shortcut.icon("menu")}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{shortcut.name}</span>
                <span className="block text-xs text-fg-secondary">{shortcut.detail}</span>
              </span>
              <ChevronRight className="ml-auto size-ds-icon-sm text-fg-secondary" />
            </DropdownMenuItem>
          ))}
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
