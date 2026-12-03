import { useState } from "react";
import { Hash, Lock, Plus, Search } from "lucide-react";
import { cn } from "cn";
import { SidebarSection } from "@/components/sidebar-section";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useChannels, useChannelSnapshot } from "./use-channels";
import { NewChannelDialog } from "./dialogs";

/**
 * "Channels" in the sidebar, above Direct messages: the channels you are in, a mention count on
 * each, Browse channels, and "+" for New channel or Browse. Shown only to someone in a team.
 */
export function ChannelsSection({ selected }: { selected: boolean }) {
  const context = useChannels();
  const snapshot = useChannelSnapshot();
  const [creating, setCreating] = useState(false);
  if (!context) return null;
  const row =
    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-ui hover:bg-sidebar-accent/70";
  const current = "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent";
  return (
    <div>
      <SidebarSection
        title="Channels"
        action={
          <DropdownMenu>
            <SidebarTooltip content="New channel or browse">
              <DropdownMenuTrigger
                aria-label="New channel or browse"
                className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground aria-expanded:bg-sidebar-accent"
              >
                <Plus className="size-4" aria-hidden="true" />
              </DropdownMenuTrigger>
            </SidebarTooltip>
            <DropdownMenuContent align="start" className="w-max">
              <DropdownMenuItem onSelect={() => setCreating(true)}>
                <Plus aria-hidden="true" />
                New channel
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={context.onBrowse}>
                <Search aria-hidden="true" />
                Browse channels
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      >
        <ul aria-label="Channels" className="space-y-0.5">
          {snapshot.channels.map((channel) => {
            const here = selected && context.selectedId === channel.id;
            const Icon = channel.private ? Lock : Hash;
            return (
              <li key={channel.id}>
                <button
                  type="button"
                  onClick={() => context.onSelect(channel.id)}
                  aria-current={here ? "page" : undefined}
                  aria-label={
                    channel.mentions
                      ? `${channel.name}, ${channel.mentions} ${channel.mentions === 1 ? "mention" : "mentions"}`
                      : channel.unread
                        ? `${channel.name}, unread`
                        : channel.name
                  }
                  className={cn(
                    row,
                    here
                      ? current
                      : channel.unread || channel.mentions
                        ? "font-medium text-sidebar-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  <span className="flex size-[18px] shrink-0 items-center justify-center">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-left">{channel.name}</span>
                  {!here && channel.mentions > 0 && (
                    <span
                      aria-hidden="true"
                      className="rounded-full bg-destructive px-1.5 text-[11px] leading-4 font-medium text-white tabular-nums"
                    >
                      {channel.mentions}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={context.onBrowse}
              aria-current={context.browsing ? "page" : undefined}
              className={cn(row, context.browsing ? current : "text-muted-foreground")}
            >
              <span className="flex size-[18px] shrink-0 items-center justify-center">
                <Search className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 truncate text-left">Browse channels</span>
            </button>
          </li>
        </ul>
      </SidebarSection>
      {creating && <NewChannelDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
