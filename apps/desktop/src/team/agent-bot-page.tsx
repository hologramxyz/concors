import { useContext, useState } from "react";
import { ArrowUpRight, Settings } from "lucide-react";
import { Chat } from "@/agents/chat";
import { AgentStartedContext } from "@/agents/context";
import { ProviderIcon } from "@/agents/provider-icon";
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
import { BotProfileFields } from "./forms";
import { botProfile } from "./bot-profile";
import { TeamHeader } from "./parts";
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
                ? "The workspace chat and its history will stay. Future messages won’t include these responsibilities."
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

/** Render the real workspace chat so sign-in, approvals, provider limits and history all
 * follow the same rules whether the user opens the bot here or in its workspace. */
export function AgentBotPage({ workspace, canEdit }: PersonalWorkspace) {
  const { place, go } = useTeam();
  const { bots, available } = useAgentBots();
  const open = useContext(AgentStartedContext);
  const [editing, setEditing] = useState(false);
  const agent = bots.find((a) => a.personalBot.id === place.room);
  if (!agent || !workspace || !available)
    return (
      <div className="flex h-full flex-col">
        <TeamHeader title="Personal bot" />
        <div className="m-auto space-y-3 p-6 text-center">
          <p>Connect the machine where you created this bot.</p>
          <Button variant="outline" onClick={() => go("personal")}>
            Back to Tasks
          </Button>
        </div>
      </div>
    );
  const bot = agent.personalBot;
  const project = workspace.projects.find((p) => p.id === agent.projectId);
  const provider = agent.providerLabel ?? agent.provider;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TeamHeader
        icon={<BotAvatar name={bot.name} size={24} working={agent.status === "working"} />}
        title={bot.name}
        selector={
          <span className="flex min-w-0 items-center gap-1.5 rounded-md bg-muted px-2 py-1 text-xs">
            <ProviderIcon provider={agent.provider} size={14} />
            <span className="truncate">Your agent · {provider}</span>
          </span>
        }
        detail={project?.name}
      >
        {open && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Open in workspace"
            title="Open in workspace"
            onClick={() => open(agent.id)}
          >
            <ArrowUpRight />
          </Button>
        )}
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
        <Chat
          key={agent.id}
          sessionId={agent.id}
          canEdit={canEdit}
          welcome={
            <div className="mx-auto flex max-h-[45%] max-w-md shrink-0 flex-col items-center gap-2 overflow-auto px-5 pb-6 text-center">
              <BotAvatar name={bot.name} size={64} />
              <p className="text-lg font-semibold">@{bot.name}</p>
              {bot.role && <p className="text-ui font-medium wrap-anywhere">{bot.role}</p>}
              <p className="line-clamp-3 shrink-0 text-ui wrap-anywhere text-muted-foreground">
                {bot.instructions}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {project?.name ?? "Workspace"} · Uses your {provider} account · No Concors credits
              </p>
            </div>
          }
        />
      </div>
      {editing && <BotSettings agent={agent} onClose={() => setEditing(false)} />}
    </div>
  );
}
