import { EmptyState } from "@/components/ui/empty-state";
import { useState } from "react";
import type { TeamView } from "@concors/api-client";
import { CalendarClock, Palette, Pencil, Settings, SlidersHorizontal, Users } from "lucide-react";
import { Tabs } from "radix-ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { BotAutomations } from "./automations";
import { BotAvatar } from "./avatars";
import { BotAccess } from "./bot-access";
import { EditBotDialog } from "./forms";
import { ModelLogo } from "./model-logo";
import { ModelPicker } from "./model-picker";
import { shortModelName, useTeam } from "./state";

const tabs = [
  { value: "general", label: "General", icon: SlidersHorizontal },
  { value: "access", label: "Access", icon: Users },
  { value: "automations", label: "Automations", icon: CalendarClock },
];
const panel =
  "chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 outline-none group-data-[mobile-drawer]/settings:px-0 data-[state=inactive]:hidden";

export function BotSettings({
  teamId,
  room,
  view,
  bot,
  working,
  onCustomize,
  onModel,
}: {
  teamId: string;
  room: string;
  view: TeamView;
  bot: TeamView["bots"][number];
  working: boolean;
  onCustomize: () => void;
  onModel: (id: string) => Promise<void>;
}) {
  const { user, home, place } = useTeam();
  const owner = user === bot.owner;
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState("general");
  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) setTab("general");
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="md"
          aria-label="Bot settings"
          title="Bot settings"
          className="max-sm:px-1.5"
        >
          <Settings />
          <span className="max-sm:hidden">Settings</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        closeLabel="Close bot settings"
        className="group/settings right-0 left-auto h-dvh max-h-dvh w-full max-w-[420px] translate-x-0 gap-0 overflow-hidden rounded-none p-0 sm:right-2 sm:h-[calc(100dvh-1rem)] sm:rounded-ds-xl"
      >
        <div className="flex shrink-0 items-center gap-2 px-5 py-4 pr-14 group-data-[mobile-drawer]/settings:pl-0">
          <DialogTitle className="shrink-0">Bot settings</DialogTitle>
          <DialogDescription className="min-w-0 truncate border-l pl-2.5 text-ui text-muted-foreground">
            @{bot.name}
          </DialogDescription>
        </div>
        <Tabs.Root
          value={tab}
          onValueChange={setTab}
          className="flex min-h-0 flex-1 flex-col text-ui"
        >
          <Tabs.List
            aria-label="Bot settings"
            className="flex shrink-0 border-b px-3 group-data-[mobile-drawer]/settings:px-0"
          >
            {tabs
              .filter(({ value }) => owner || value !== "automations")
              .map(({ value, label, icon: Icon }) => (
                <Tabs.Trigger
                  value={value}
                  key={value}
                  className="-mb-px flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-2 border-transparent px-1 py-3 font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-1 focus-visible:ring-focus focus-visible:outline-none data-[state=active]:border-foreground data-[state=active]:text-foreground"
                >
                  <Icon className="size-4 max-[390px]:hidden" />
                  {label}
                </Tabs.Trigger>
              ))}
          </Tabs.List>
          <Tabs.Content value="general" className={panel}>
            <div className="space-y-6">
              <div className="flex flex-col items-center gap-ds-2 rounded-ds-lg bg-surface-raised p-ds-5 text-center">
                <BotAvatar
                  name={bot.name}
                  appearance={bot.appearance}
                  size={72}
                  animate
                  working={working}
                />
                <h3 className="max-w-full truncate text-lg font-medium">@{bot.name}</h3>
                {bot.role && <p className="wrap-anywhere text-muted-foreground">{bot.role}</p>}
                {owner ? (
                  <div className="mt-1 flex flex-wrap justify-center gap-2">
                    <Button size="md" variant="outline" onClick={() => setEditing(true)}>
                      <Pencil /> Edit bot
                    </Button>
                    <Button size="md" variant="outline" onClick={onCustomize}>
                      <Palette /> Customize character
                    </Button>
                  </div>
                ) : (
                  <p className="text-muted-foreground">
                    Owned by{" "}
                    {view.members.find((member) => member.id === bot.owner)?.name ?? "a teammate"}
                  </p>
                )}
              </div>
              <section className="space-y-2">
                <h3 className="font-medium">Model</h3>
                <p className="text-xs text-muted-foreground">
                  Concors Managed uses the sender’s bot credits.
                </p>
                {owner && home.data?.models.length ? (
                  <ModelPicker label="Change bot model" model={bot.model} onSelect={onModel} />
                ) : (
                  <div className="flex min-h-[36px] items-center gap-ds-2 rounded-ds-md bg-fill-control px-ds-3">
                    <ModelLogo model={bot.model} size={16} />
                    <span className="truncate">
                      {home.data?.modelDetails?.find((model) => model.id === bot.model)?.name ??
                        shortModelName(bot.model)}
                    </span>
                  </div>
                )}
                {owner && (
                  <p className="text-xs text-muted-foreground">
                    Used for all chats and automations.
                  </p>
                )}
              </section>
              <section className="space-y-2">
                <h3 className="font-medium">Job</h3>
                {bot.instructions ? (
                  <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground/90">
                    {bot.instructions}
                  </p>
                ) : (
                  <EmptyState compact title="No instructions yet" inset="flush" />
                )}
              </section>
              <p className="pt-ds-2 text-xs leading-relaxed text-fg-secondary">
                Replies use your credits. The bot can work across projects on your connected machine
                using your accounts.{" "}
                {place.solo ? "Your bot’s notes are private." : "Notes are shared with the team."}
              </p>
            </div>
          </Tabs.Content>
          <Tabs.Content value="access" className={panel}>
            <BotAccess bot={bot} view={view} />
          </Tabs.Content>
          {/* Preserve the draft and one-time webhook token across tabs. Closing settings clears both. */}
          {owner && (
            <Tabs.Content
              value="automations"
              data-content-panel="body"
              className={panel}
              forceMount
            >
              <BotAutomations
                team={teamId}
                room={room}
                name={bot.name}
                active={tab === "automations"}
              />
            </Tabs.Content>
          )}
        </Tabs.Root>
        {owner && editing && <EditBotDialog bot={bot} onClose={() => setEditing(false)} />}
      </DialogContent>
    </Dialog>
  );
}
