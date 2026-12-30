import { EmptyState } from "@/components/ui/empty-state";
import { useContext, useRef, useState, type ComponentProps } from "react";
import type { TeamView } from "@concors/api-client";
import { CalendarClock, Palette, Pencil, SlidersHorizontal, Users } from "lucide-react";
import { cn } from "cn";
import { Tabs } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/form-field";
import { settingsInset } from "@/views/settings-classes";
import { PageSection, SettingsCard } from "@/views/settings-primitives";
import { BotSettingsFade, BotSettingsPanel } from "./bot-settings-panel";
import { BotAutomations } from "./automations";
import { BotAvatar } from "./avatars";
import { BotAccess } from "./bot-access";
import { BotSettingsInPane } from "./bot-settings-pane";
import { BotProfileInPlace, EditBotDialog } from "./forms";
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
  if (open !== shown) {
    setShown(open);
    if (open) setTab("general");
  }
  const avatar = (
    <BotAvatar name={bot.name} appearance={bot.appearance} size={72} animate working={working} />
  );
  const model =
    owner && home.data?.models.length ? (
      <ModelPicker label="Change bot model" model={bot.model} onSelect={onModel} />
    ) : (
      <div className="flex min-h-[36px] items-center gap-ds-2 rounded-ds-md bg-fill-control px-ds-3">
        <ModelLogo model={bot.model} size={16} />
        <span className="truncate">
          {home.data?.modelDetails?.find((model) => model.id === bot.model)?.name ??
            shortModelName(bot.model)}
        </span>
      </div>
    );
  const job = bot.instructions ? (
    <p className="leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground/90">
      {bot.instructions}
    </p>
  ) : (
    <EmptyState compact title="No instructions yet" inset="flush" />
  );
  return (
    <Dialog
      {...(open === undefined ? {} : { open })}
      onOpenChange={(next) => {
        if (next) setTab("general");
        onOpenChange?.(next);
      }}
    >
      <BotSettingsPanel name={bot.name} trigger={trigger}>
        <Tabs.Root
          value={tab}
          onValueChange={setTab}
          className="flex min-h-0 flex-1 flex-col text-ui"
        >
          <Tabs.List
            aria-label="Bot settings"
            className="flex shrink-0 border-b px-3 group-data-[mobile-drawer]/settings:px-0 group-data-[pane=beside]/settings:pt-ds-3 group-data-[pane=beside]/settings:pr-ds-12"
          >
            {tabs
              .filter(({ value }) => automated || value !== "automations")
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
          {/* As a pane it is edited in place, and what was typed is kept while another tab shows. */}
          <Panel value="general" {...(pane && { forceMount: true })}>
            <div>
              <div
                className={cn(
                  "flex flex-col items-center gap-ds-2 text-center",
                  pane ? "mb-ds-5" : "mb-ds-section rounded-ds-lg bg-surface-raised p-ds-5",
                )}
              >
                {owner ? (
                  // The character opens from the avatar itself, as in the empty chat's header. The badge sits
                  // on the avatar's edge, so it is drawn at full contrast: it is the only way in.
                  <button
                    type="button"
                    aria-label="Customize character"
                    onClick={onCustomize}
                    className="relative -m-ds-1 rounded-ds-lg p-ds-1 outline-none focus-visible:ring-1 focus-visible:ring-focus"
                  >
                    {avatar}
                    <span
                      aria-hidden="true"
                      className="absolute right-ds-1 bottom-ds-1 flex size-ds-5 items-center justify-center rounded-full border border-border-default bg-surface-raised text-fg-primary shadow-(--ds-shadow-floating)"
                    >
                      <Palette className="size-ds-icon-sm" />
                    </span>
                  </button>
                ) : (
                  avatar
                )}
                <h3 className="max-w-full truncate text-lg font-medium">{bot.name}</h3>
                {!pane && bot.role && (
                  <p className="wrap-anywhere text-muted-foreground">{bot.role}</p>
                )}
                {owner ? (
                  !pane && (
                    <Button
                      size="md"
                      variant="outline"
                      className="mt-1"
                      onClick={() => setEditing(true)}
                    >
                      <Pencil /> Edit bot
                    </Button>
                  )
                ) : (
                  <p className="text-muted-foreground">
                    Owned by{" "}
                    {view.members.find((member) => member.id === bot.owner)?.name ?? "a teammate"}
                  </p>
                )}
              </div>
              {pane ? (
                owner ? (
                  <BotProfileInPlace bot={bot}>
                    <Field group label="Model">
                      {model}
                    </Field>
                  </BotProfileInPlace>
                ) : (
                  <SettingsCard>
                    <Field group label="Bot name" className={settingsInset}>
                      <p>@{bot.name}</p>
                    </Field>
                    {bot.role && (
                      <Field group label="Role" className={settingsInset}>
                        <p className="wrap-anywhere">{bot.role}</p>
                      </Field>
                    )}
                    <Field group label="Responsibilities" className={settingsInset}>
                      {job}
                    </Field>
                    <Field group label="Model" className={settingsInset}>
                      {model}
                    </Field>
                  </SettingsCard>
                )
              ) : (
                <>
                  <PageSection title="Model">{model}</PageSection>
                  <PageSection title="Job">
                    <SettingsCard>
                      <div className={settingsInset}>{job}</div>
                    </SettingsCard>
                  </PageSection>
                </>
              )}
              <p className="mt-ds-5 text-xs leading-relaxed text-fg-secondary">
                Replies use your credits.{" "}
                {place.solo ? "Notes are private." : "Notes are shared with the team."}
              </p>
            </div>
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
        {owner && editing && <EditBotDialog bot={bot} onClose={() => setEditing(false)} />}
      </BotSettingsPanel>
    </Dialog>
  );
}
