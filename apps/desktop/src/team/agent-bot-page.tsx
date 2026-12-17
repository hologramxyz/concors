import { useContext, useMemo, useState } from "react";
import { Bot, Settings } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Chat } from "@/agents/chat";
import { AgentStartedContext } from "@/agents/context";
import { ProviderIcon } from "@/agents/provider-icon";
import { CompactLayoutContext } from "@/components/compact-layout";
import { AgentHeader } from "@/components/ui/agent-header";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { PersonalWorkspace } from "@/personal/tasks";
import { useAgentBots, type AgentBot } from "./agent-bots";
import { BotAvatar } from "./avatars";
import { useBotColor } from "./bot-color";
import { BotProfileFields } from "./forms";
import { botProfile } from "./bot-profile";
import { HeaderLabel, TeamHeader } from "./parts";
import { useTeam } from "./state";
import { useSubmit } from "./use-submit";

function BotSettings({ agent, onClose }: { agent: AgentBot; onClose: () => void }) {
  const { connection } = useAgentBots();
  const { go } = useTeam();
  const [remove, setRemove] = useState(false);
  const { error, busy, onSubmit } = useSubmit(async (form) => {
    if (!connection) throw new Error("Reconnect this machine to edit this bot.");
    const { outcome } = await connection.requestAgent(
      {
        kind: "edit-personal-bot",
        sessionId: agent.id,
        expectedRevision: agent.revision,
        profile: remove ? null : botProfile(form),
      },
      crypto.randomUUID(),
    );
    if (outcome.status === "error") throw new Error(outcome.message);
    onClose();
    if (remove) go("personal");
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>
              {remove ? "Remove @" + agent.personalBot.name + " from Bots?" : "Bot settings"}
            </DialogTitle>
            <DialogDescription>
              {remove
                ? "This bot will disappear from Bots. Its private history stays on this machine."
                : "This bot uses your agent on this machine. Changes apply to future messages in this chat."}
            </DialogDescription>
          </DialogHeader>
          {!remove && <BotProfileFields personal fixedName bot={agent.personalBot} />}
          {error && (
            <p role="alert" className="text-ui text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            {!remove && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-destructive"
                onClick={() => setRemove(true)}
              >
                Remove bot
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy} variant={remove ? "destructive" : "default"}>
              {remove ? "Remove bot" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A provider switch rebinds this bot in place. Never open a workspace tab for it. */
export function AgentBotPage({ workspace, canEdit }: PersonalWorkspace) {
  const { place, go } = useTeam();
  const { bots, available } = useAgentBots();
  const compact = useContext(CompactLayoutContext);
  const [editing, setEditing] = useState(false);
  const agent = bots.find((a) => a.personalBot.id === place.room);
  const name = agent?.personalBot.name;
  const tint = useBotColor(name, null);
  const chatBot = useMemo(
    () => ({
      avatar: (working: boolean) => <BotAvatar name={name ?? "bot"} size={24} working={working} />,
      tint,
    }),
    [name, tint],
  );
  if (!agent || !workspace || !available)
    return (
      <div className="flex h-full flex-col">
        <TeamHeader title="Personal bot" />
        <EmptyState
          icon={<Bot />}
          title="This bot’s machine isn’t connected"
          description="Connect the machine where you created this bot."
          action={
            <Button size="xl" onClick={() => go("personal")}>
              Back to Tasks
            </Button>
          }
        />
      </div>
    );
  const bot = agent.personalBot;
  const provider = agent.providerLabel ?? agent.provider;
  const working = agent.status === "working";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        title={bot.name}
        selector={
          <HeaderLabel>
            <ProviderIcon provider={agent.provider} size={14} />
            <span className="shrink-0">Your agent</span>
            <span className="truncate">{provider}</span>
          </HeaderLabel>
        }
      >
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Bot settings"
          title="Bot settings"
          disabled={!canEdit}
          onClick={() => setEditing(true)}
        >
          <Settings />
        </Button>
      </TeamHeader>
      <div className="flex min-h-0 flex-1">
        <AgentStartedContext value={undefined}>
          <Chat
            key={agent.id}
            sessionId={agent.id}
            canEdit={canEdit}
            bot={chatBot}
            // The bot's identity floats over its conversation, as a team bot's does. The phone
            // keeps it in its header and its welcome.
            agentHeader={
              !compact && (
                <AgentHeader
                  name={bot.name}
                  avatar={<BotAvatar name={bot.name} size={56} working={working} animate />}
                />
              )
            }
            welcome={
              <div className="mx-auto flex max-h-[45%] max-w-md shrink-0 flex-col items-center gap-2 overflow-auto px-5 pb-6 text-center">
                {compact && (
                  <>
                    <BotAvatar name={bot.name} size={64} />
                    <p className="text-lg font-semibold">@{bot.name}</p>
                  </>
                )}
                {bot.role && <p className="text-ui font-medium wrap-anywhere">{bot.role}</p>}
                <p className="line-clamp-3 shrink-0 text-ui wrap-anywhere text-muted-foreground">
                  {bot.instructions}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  <span className="mr-ds-3">Uses your {provider} account</span>
                  <span>No Concors credits</span>
                </p>
              </div>
            }
          />
        </AgentStartedContext>
      </div>
      {editing && <BotSettings agent={agent} onClose={() => setEditing(false)} />}
    </div>
  );
}
