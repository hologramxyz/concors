import { useContext, useState } from "react";
import {
  BOT_JOB_CAPABILITY,
  QUEUED_COMPLETION_CAPABILITY,
  isPersonalBotChat,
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
import { useFleet } from "@/machines/fleet-context";
import { TeamContext } from "./state";
import { useAudience } from "./sharing";
import { useAssignment } from "./host-jobs";
import { jobLabels } from "./job-control";
import { JobProgress, NewRequest } from "./thread-jobs";

export function SessionAssignment({
  agent,
  title,
  machineId,
}: {
  agent: AgentInfo;
  title?: string;
  machineId?: string | undefined;
}) {
  const state = useContext(TeamContext);
  const fleet = useFleet();
  const { active, latest, index, machine } = useAssignment(agent, machineId);
  const audience = useAudience(machine, agent.id);
  const [open, setOpen] = useState<"request" | "progress" | null>(null);
  const close = () => setOpen(null);
  const source = fleet?.sources.find(
    (s) => s.host.machineId === machine && !s.indexed && s.canEdit,
  );
  if (!state?.user || !index || !machine || !source || agent.supervisor || isPersonalBotChat(agent))
    return null;
  const { provider } = agent;
  if (provider !== "codex" && provider !== "claude") return null;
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
  if (!latest && !available) return null;
  const current = bots.find((b) => b.id === latest?.botId);
  const shared = audience?.length
    ? "New messages also appear in " + audience.map((s) => s.label).join(", ") + "."
    : "This does not share the chat with a channel.";
  const refresh = async () => {
    if (activeTeam) void data.refresh();
    if (solo) void soloData.refresh();
    await index.refresh();
  };
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="max-w-[42%] min-w-0"
        onClick={() => setOpen(latest ? "progress" : "request")}
      >
        <span className="truncate">
          {latest ? (current?.name ?? "Bot") + " · " + jobLabels[latest.status] : "Assign to bot"}
        </span>
      </Button>
      {open === "request" && !active && available && (
        <NewRequest
          scope={{
            machineId: machine,
            projectId: agent.projectId,
            provider,
            sessionId: agent.id,
            title: title || chatName(agent) || "",
            teams,
            audience: shared,
          }}
          bots={bots}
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
              <DialogTitle>Bot assignment</DialogTitle>
              <DialogDescription>
                Replying in the chat pauses future bot steps. A running step can still finish.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <JobProgress job={latest} bot={current} refresh={refresh} />
              {!active && available && (
                <Button onClick={() => setOpen("request")}>Assign again</Button>
              )}
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
