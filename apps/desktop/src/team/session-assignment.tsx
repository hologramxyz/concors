import { useContext, useRef, useState, type ReactNode } from "react";
import type { TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
import { ArrowUpRight, Bot, ChevronDown } from "lucide-react";
import { BotAvatar } from "./avatars";
import { BotDot } from "./bot-directory";
import {
  BOT_JOB_CAPABILITY,
  QUEUED_COMPLETION_CAPABILITY,
  isPersonalBotChat,
  agentProviderName,
  type AgentInfo,
} from "@concors/protocol";
import { chatName } from "@/agents/chat-actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFleet } from "@/machines/fleet-context";
import { CompactLayoutContext } from "@/components/compact-layout";
import { TeamContext } from "./state";
import { useAudience } from "./sharing";
import { heldByQueue } from "./ended-bot-work";
import { useAssignment } from "./host-jobs";
import { jobLabels } from "./job-control";
import { JobProgress, NewRequest } from "./thread-jobs";
import { apiCache, useApiResource } from "@/data/api-resource";
import { connectedBots, takesTasks, type ConnectedBot } from "./external-provider";
import { SendToConnected } from "./send-to-connected";

/**
 * The control that hands a chat to a bot. A chat's header has it as an "Assign to bot" button.
 * A task passes its `owner` label instead: there the owner is the control, so picking who does the
 * work happens where the task says who does it now, and the label stays when nothing can be
 * assigned. Connected bots (Devin, Grok) cannot steer a chat on this machine, so the header leaves
 * them out. A task in the person's own Tasks lists them apart, under Send to: picking one sends
 * the task's goal to that bot (send-to-connected.tsx) and leaves the chat as it is.
 */
interface Bots {
  list: TeamView["bots"];
  teams: Map<string, string>;
}

export function SessionAssignment({
  agent,
  title,
  machineId,
  owner,
}: {
  agent: AgentInfo;
  title?: string;
  machineId?: string | undefined;
  owner?: ReactNode;
}) {
  const state = useContext(TeamContext);
  const fleet = useFleet();
  const { active, latest, index, machine } = useAssignment(agent, machineId);
  const audience = useAudience(machine, agent.id);
  const [open, setOpen] = useState<"request" | "progress" | null>(null);
  const [picked, pick] = useState<string>();
  const [sending, send] = useState<ConnectedBot>();
  const phone = useContext(CompactLayoutContext);
  const ownerButton = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(null);
    // The form opens from a menu item that is gone by now, so focus has nowhere to go back to.
    requestAnimationFrame(() => ownerButton.current?.focus());
  };
  const source = fleet?.sources.find(
    (s) => s.host.machineId === machine && !s.indexed && s.canEdit,
  );
  // Connected bots' work shows only in the person's own Tasks, so only a task there offers them.
  const personal = owner && state?.user && !state.activeTeam ? state.solo : undefined;
  const own = personal ? connectedBots(state?.soloData.data, state?.user ?? "") : [];
  // Whether a bot is connected now, and a Grok Bot has replies, is only in its chat, so each chat
  // is read before the bot is offered.
  const chats = useApiResource(
    "connected-chats:" + (personal?.id ?? "") + ":" + own.map((c) => c.roomId).join(","),
    () => Promise.all(own.map((c) => api.teamRoom(personal?.id ?? "", c.roomId).catch(() => null))),
    { enabled: own.length > 0 },
  );
  if (!state?.user || agent.supervisor || isPersonalBotChat(agent)) return owner ?? null;
  const connected = own.filter((c, at) => takesTasks(c.provider, chats.data?.[at]?.external));
  const menu = (bots: Bots) => (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={ownerButton}
            variant="outline"
            size="sm"
            className="max-w-[50%] min-w-0 gap-ds-1"
          >
            {/* The name starts with the role and keeps the owner shown, so voice control can
                target the button by what is on it. */}
            <span className="sr-only">Owner </span>
            {owner}
            <ChevronDown className="size-ds-icon-xs text-fg-secondary" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={16} className="w-56 max-w-[90vw]">
          {bots.list.length > 0 && (
            <DropdownMenuGroup>
              <DropdownMenuLabel>Assign to bot</DropdownMenuLabel>
              {bots.list.map((bot) => {
                const twin = bots.list.some((b) => b.id !== bot.id && b.name === bot.name);
                return (
                  <DropdownMenuItem
                    key={bot.id}
                    onSelect={() => {
                      pick(bot.id);
                      setOpen("request");
                    }}
                  >
                    <BotAvatar name={bot.name} appearance={bot.appearance} size={16} />
                    <span className="truncate">{bot.name}</span>
                    {twin && (
                      <span className="max-w-1/2 truncate text-xs text-fg-secondary">
                        {bots.teams.get(bot.id) === state.activeTeam?.id
                          ? state.activeTeam?.name
                          : "Personal"}
                      </span>
                    )}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
          )}
          {connected.length > 0 && (
            <DropdownMenuGroup>
              <DropdownMenuLabel>Send to</DropdownMenuLabel>
              {connected.map((target) => (
                <DropdownMenuItem key={target.bot.id} onSelect={() => send(target)}>
                  <BotAvatar name={target.bot.name} appearance={target.bot.appearance} size={16} />
                  <span className="truncate">{target.bot.name}</span>
                  {/* Devin's work opens outside Concors, as its rows in Tasks say. */}
                  {target.provider === "devin" && (
                    <ArrowUpRight className="ml-auto size-ds-icon-xs text-fg-secondary" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {sending && personal && (
        <SendToConnected
          team={personal.id}
          target={sending}
          title={title || chatName(agent) || ""}
          close={() => {
            send(undefined);
            requestAnimationFrame(() => ownerButton.current?.focus());
          }}
          sent={() => {
            // The bot's work is a row of its own: fetch it now, not at the next poll.
            for (const list of ["devin-sessions:", "grok-tasks:"])
              apiCache().invalidate(list + personal.id);
          }}
        />
      )}
    </>
  );
  // With no machine to run a job on, a task can still go to a connected bot.
  const only = connected.length ? menu({ list: [], teams: new Map() }) : (owner ?? null);
  if (!index || !machine || !source) return only;
  const { provider } = agent;
  const { data, activeTeam, soloData, solo } = state;
  const teams = new Map<string, string>();
  const bots = [
    { team: activeTeam, view: data.data },
    { team: solo, view: soloData.data },
  ].flatMap(({ team, view }) => {
    if (!team || !view) return [];
    return view.bots.filter((bot) => {
      if (!bot.canDm || bot.externalProvider) return false;
      teams.set(bot.id, team.id);
      return true;
    });
  });
  const connection = source.connection.state;
  const caps = connection.status === "ready" ? connection.daemon.capabilities : undefined;
  const available =
    bots.length > 0 &&
    caps?.includes(BOT_JOB_CAPABILITY) &&
    caps.includes(QUEUED_COMPLETION_CAPABILITY) &&
    !!audience &&
    !!index.data &&
    (!agent.botStart || agent.botStart.userId === state.user);
  // The daemon may surface an approval before the host index sees the launch.
  // A job can steer the chat for at most 30 minutes. Older chats stay assignable
  // even after the job has dropped out of the host’s recent history.
  const pendingLaunch =
    agent.botStart?.jobId && index.requestedAt - Date.parse(agent.startedAt) < 30 * 60_000;
  // A chat's header gives a bot the chat from Share, so it only shows a bot already at work.
  if (!latest && (!owner || !available || pendingLaunch)) return only;
  const current = bots.find((b) => b.id === latest?.botId);
  const status =
    latest?.status === "working" && (agent.status === "needs_input" || agent.pending?.length)
      ? "needs_input"
      : latest && heldByQueue(latest, agent)
        ? "waiting"
        : latest?.status;
  const label = status ? (current?.name ?? "Bot") + " " + jobLabels[status] : "Assign to bot";
  const shared = audience?.length
    ? "New messages also appear in " + audience.map((s) => s.label).join(", ") + "."
    : "The chat stays private.";
  const refresh = async () => {
    if (activeTeam) void data.refresh();
    if (solo) void soloData.refresh();
    await index.refresh();
  };
  return (
    <>
      {owner && !latest ? (
        menu({ list: bots, teams })
      ) : (
        <>
          {!active && owner}
          <Button
            variant="outline"
            size="sm"
            aria-label={label}
            title={active ? "Assigned to " + label : label}
            aria-haspopup="dialog"
            data-bot-work
            className={phone ? "shrink-0 gap-ds-1" : "max-w-[50%] min-w-0 gap-ds-1"}
            onClick={() => setOpen(latest ? "progress" : "request")}
          >
            {current ? (
              <BotAvatar name={current.name} appearance={current.appearance} size={16} />
            ) : (
              <Bot />
            )}
            <span className="truncate">
              {/* On a phone the avatar says which bot, so the words left are how it is going. */}
              {status && phone ? (
                jobLabels[status]
              ) : status ? (
                <>
                  {current?.name ?? "Bot"}
                  <span className="font-normal text-fg-secondary"> {jobLabels[status]}</span>
                </>
              ) : (
                "Assign to bot"
              )}
            </span>
            {status && <ChevronDown className="size-ds-icon-xs text-fg-secondary" />}
            {/* Where there is room for the avatar alone (a closed Duo's strip), the dot says it needs
                the person, as it does on the bots' button. */}
            {status === "needs_input" && (
              <span data-bot-needs className="hidden">
                <BotDot needsYou place="top-0.5 right-0.5" />
              </span>
            )}
          </Button>
        </>
      )}
      {open === "request" && !active && available && (
        <NewRequest
          scope={{
            machineId: machine,
            projectId: agent.projectId,
            provider,
            providerName: agent.providerLabel ?? agentProviderName(provider),
            sessionId: agent.id,
            title: title || chatName(agent) || "",
            teams,
            audience: shared,
          }}
          bots={bots}
          initial={picked}
          close={close}
          refresh={refresh}
        />
      )}
      {open && latest && (open === "progress" || active) && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) close();
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{current?.name ?? "Bot"} in this chat</DialogTitle>
              <DialogDescription>
                Replying in the chat pauses future bot steps. A running step can still finish.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <JobProgress inSession job={latest} bot={current} refresh={refresh} />
              {owner && !active && available && (
                <Button onClick={() => setOpen("request")}>Assign again</Button>
              )}
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
