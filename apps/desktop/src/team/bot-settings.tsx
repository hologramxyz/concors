import { EmptyState } from "@/components/ui/empty-state";
import { useContext, useRef, useState, type ComponentProps } from "react";
import type { TeamView } from "@concors/api-client";
import { CalendarClock, Pencil, SlidersHorizontal, TriangleAlert, Users } from "lucide-react";
import { Tabs } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { settingsInset } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { BotSettingsFade, BotSettingsPanel, BotSettingsRow } from "./bot-settings-panel";
import { BotAutomations } from "./automations";
import { BotAvatar } from "./avatars";
import { BotAccess } from "./bot-access";
import { BotHeader, CustomizeAvatar } from "./bot-header";
import { BotInformation } from "./bot-information";
import { BotSettingsInPane, useLeaveOnEscape } from "./bot-settings-pane";
import { EditBotDialog } from "./forms";
import { ModelLogo } from "./model-logo";
import { ModelPicker } from "./model-picker";
import { shortModelName, useTeam } from "./state";
import { useEditBot } from "./use-edit-bot";

const tabs = [
  { value: "general", label: "General", icon: SlidersHorizontal },
  { value: "access", label: "Access", icon: Users },
  { value: "automations", label: "Automations", icon: CalendarClock },
];
const panel =
  "chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 outline-none group-data-[mobile-drawer]/settings:px-0 data-[state=inactive]:hidden";

function Panel(props: ComponentProps<typeof Tabs.Content>) {
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <BotSettingsFade scroller={scroller}>
      <Tabs.Content ref={scroller} className={panel} {...props} />
    </BotSettingsFade>
  );
}

export function BotSettings({
  teamId,
  room,
  view,
  bot,
  working,
  onCustomize,
  onModel,
  open,
  onOpenChange,
  trigger = true,
}: {
  teamId: string;
  /** Its chat, which its automations run in: without one yet, they are not offered. */
  room: string | undefined;
  view: TeamView;
  bot: TeamView["bots"][number];
  working: boolean;
  onCustomize: () => void;
  onModel: (id: string) => Promise<void>;
  /** Opened from outside (the header's pencil), it starts on General, as its button does. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: boolean;
}) {
  const pane = !!useContext(BotSettingsInPane);
  const { user, home, place } = useTeam();
  const owner = user === bot.owner;
  const automated = owner && !!room;
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState("general");
  const [shown, setShown] = useState(open);
  const save = useEditBot(bot, () => setEditing(false));
  useLeaveOnEscape(pane && editing && tab === "general", () => {
    if (!save.busy) setEditing(false);
  });
  if (open !== shown) {
    setShown(open);
    if (open) setTab("general");
  }
  const ownerName = view.members.find((member) => member.id === bot.owner)?.name ?? "a teammate";
  const avatar = (
    <BotAvatar name={bot.name} appearance={bot.appearance} size={72} animate working={working} />
  );
  const editsModel = owner && !!home.data?.models.length;
  const modelName = (
    <>
      {editsModel && !home.data?.models.includes(bot.model) ? (
        <TriangleAlert aria-hidden="true" className="size-ds-icon-sm text-status-warning-mark" />
      ) : (
        <ModelLogo model={bot.model} size={16} />
      )}
      <span className="truncate">
        {home.data?.modelDetails?.find((model) => model.id === bot.model)?.name ??
          shortModelName(bot.model)}
      </span>
    </>
  );
  const model = editsModel ? (
    <ModelPicker label="Change bot model" model={bot.model} onSelect={onModel} />
  ) : (
    <div className="flex min-h-[36px] items-center gap-ds-2 rounded-ds-md bg-fill-control px-ds-3">
      {modelName}
    </div>
  );
  const note = (
    <>
      Replies use your credits.{" "}
      {place.solo ? "Notes are private." : "Notes are shared with the team."}
    </>
  );
  return (
    <Dialog
      {...(open === undefined ? {} : { open })}
      onOpenChange={(next) => {
        if (next) setTab("general");
        onOpenChange?.(next);
      }}
    >
      <BotSettingsPanel
        name={bot.name}
        trigger={trigger}
        header={
          <BotHeader bot={bot} working={working} onCustomize={owner ? onCustomize : undefined} />
        }
      >
        <Tabs.Root
          value={tab}
          onValueChange={setTab}
          className="flex min-h-0 flex-1 flex-col text-ui"
        >
          <Tabs.List
            aria-label="Bot settings"
            className="flex shrink-0 border-b px-3 group-data-[mobile-drawer]/settings:px-0 group-data-[pane]/settings:@container/tabs"
          >
            {tabs
              .filter(({ value }) => automated || value !== "automations")
              .map(({ value, label, icon: Icon }) => (
                <Tabs.Trigger
                  value={value}
                  key={value}
                  // A pane's tabs are a third each, also where a bot has two, with their labels on
                  // one line: under 336px three have no room for their icons, and under 276px
                  // each is as wide as its label, 4px from the next at the least.
                  className="-mb-px flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-2 border-transparent px-1 py-3 font-medium text-muted-foreground transition-colors group-data-[pane]/settings:grow-0 group-data-[pane]/settings:basis-1/3 group-data-[pane]/settings:whitespace-nowrap hover:text-foreground focus-visible:ring-1 focus-visible:ring-focus focus-visible:outline-none data-[state=active]:border-foreground data-[state=active]:text-foreground @max-[276px]/tabs:grow! @max-[276px]/tabs:basis-auto! @max-[276px]/tabs:px-0.5"
                >
                  <Icon className="size-4 max-[390px]:hidden @max-[336px]/tabs:hidden" />
                  {label}
                </Tabs.Trigger>
              ))}
          </Tabs.List>
          {/* Another tab keeps what is typed in place here. */}
          <Panel value="general" {...(pane && editing && { forceMount: true })}>
            {pane ? (
              <BotInformation
                bot={bot}
                owner={owner ? undefined : ownerName}
                runsOn={
                  editsModel ? model : <BotSettingsRow label="Model">{modelName}</BotSettingsRow>
                }
                note={note}
                edit={
                  owner ? { ...save, on: editing, set: setEditing, saving: save.busy } : undefined
                }
              />
            ) : (
              <div>
                <div className="mb-ds-section flex flex-col items-center gap-ds-2 rounded-ds-lg bg-surface-raised p-ds-5 text-center">
                  {owner ? (
                    <CustomizeAvatar onClick={onCustomize}>{avatar}</CustomizeAvatar>
                  ) : (
                    avatar
                  )}
                  <h3 className="max-w-full truncate text-lg font-medium">{bot.name}</h3>
                  {bot.role && <p className="wrap-anywhere text-muted-foreground">{bot.role}</p>}
                  {owner ? (
                    <Button
                      size="md"
                      variant="outline"
                      className="mt-1"
                      onClick={() => setEditing(true)}
                    >
                      <Pencil /> Edit bot
                    </Button>
                  ) : (
                    <p className="text-muted-foreground">Owned by {ownerName}</p>
                  )}
                </div>
                <PageSection title="Model">{model}</PageSection>
                <PageSection title="Job">
                  <SettingsCard>
                    <div className={settingsInset}>
                      {bot.instructions ? (
                        <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground/90">
                          {bot.instructions}
                        </p>
                      ) : (
                        <EmptyState compact title="No instructions yet" inset="flush" />
                      )}
                    </div>
                  </SettingsCard>
                </PageSection>
                <p className="mt-ds-5 text-xs leading-relaxed text-fg-secondary">{note}</p>
              </div>
            )}
          </Panel>
          <Panel value="access">
            <BotAccess bot={bot} view={view} />
          </Panel>
          {/* Preserve the draft and one-time webhook token across tabs. Closing settings clears both.
              Not a content panel: its cost note sits at the foot, and the empty state centres in
              the space above it, which a panel would place it against instead. */}
          {automated && (
            <Panel value="automations" forceMount>
              <BotAutomations team={teamId} room={room} active={tab === "automations"} />
            </Panel>
          )}
        </Tabs.Root>
        {owner && editing && !pane && <EditBotDialog bot={bot} onClose={() => setEditing(false)} />}
      </BotSettingsPanel>
    </Dialog>
  );
}
