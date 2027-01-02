import { useContext, useState } from "react";
import { Bot, ChevronDown } from "lucide-react";
import { BotAvatar } from "./avatars";
import { BotDot } from "./bot-directory";
import { isPersonalBotChat, type AgentInfo } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { CompactLayoutContext } from "@/components/compact-layout";
import { TeamContext } from "./state";
import { heldByQueue } from "./ended-bot-work";
import { useAssignment } from "./host-jobs";
import { jobLabels } from "./job-control";
import { JobProgress } from "./thread-jobs";

/** The bot working in this chat and how it is going. A bot is given a chat from the chat's
 * Share control, the same way a teammate is, so nothing here starts one. */
export function SessionAssignment({
  agent,
  machineId,
}: {
  agent: AgentInfo;
  title?: string;
  machineId?: string | undefined;
}) {
  const state = useContext(TeamContext);
  const { latest, index, machine } = useAssignment(agent, machineId);
  const [open, setOpen] = useState(false);
  const phone = useContext(CompactLayoutContext);
  if (!state?.user || !index || !machine || !latest || agent.supervisor || isPersonalBotChat(agent))
    return null;
  const { data, activeTeam, soloData, solo } = state;
  const current = [data.data, soloData.data]
    .flatMap((view) => view?.bots ?? [])
    .find((b) => b.id === latest.botId);
  const status =
    latest.status === "working" && (agent.status === "needs_input" || agent.pending?.length)
      ? "needs_input"
      : heldByQueue(latest, agent)
        ? "waiting"
        : latest.status;
  const label = (current?.name ?? "Bot") + " " + jobLabels[status];
  const refresh = async () => {
    if (activeTeam) void data.refresh();
    if (solo) void soloData.refresh();
    await index.refresh();
  };
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        data-bot-work
        className={phone ? "shrink-0 gap-ds-1" : "max-w-[50%] min-w-0 gap-ds-1"}
        onClick={() => setOpen(true)}
      >
        {current ? (
          <BotAvatar name={current.name} appearance={current.appearance} size={16} />
        ) : (
          <Bot />
        )}
        <span className="truncate">
          {/* On a phone the avatar says which bot, so the words left are how it is going. */}
          {phone ? (
            jobLabels[status]
          ) : (
            <>
              {current?.name ?? "Bot"}
              <span className="font-normal text-fg-secondary"> {jobLabels[status]}</span>
            </>
          )}
        </span>
        <ChevronDown className="size-ds-icon-xs text-fg-secondary" />
        {/* Where there is room for the avatar alone (a closed Duo's strip), the dot says it needs
            the person, as it does on the bots' button. */}
        {status === "needs_input" && (
          <span data-bot-needs className="hidden">
            <BotDot needsYou place="top-0.5 right-0.5" />
          </span>
        )}
      </Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{current?.name ?? "Bot"} in this chat</DialogTitle>
              <DialogDescription>
                Replying in the chat pauses future bot steps. A running step can still finish.
              </DialogDescription>
            </DialogHeader>
            <DialogBody>
              <JobProgress inSession job={latest} bot={current} refresh={refresh} />
            </DialogBody>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
