import { useAssignment } from "@/team/host-jobs";
import { useContext } from "react";
import { TeamContext } from "@/team/state";
import { botStartFor } from "@/team/bot-start";
import { agentProviderName, type AgentInfo } from "@concors/protocol";
import { ArrowUpRight } from "lucide-react";
import { ProviderIcon } from "@/agents/provider-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MachineIcon } from "@/machines/machine-icon";
import { BotAvatar } from "@/team/avatars";
import { ProjectImage } from "@/workspace/project-image";
import { projectImageProps, type WorkspaceImage } from "@/workspace/use-project-icons";

export interface TaskOrigin {
  label: string;
  local: boolean;
  icon?: string | null | undefined;
  project: string;
}

export function TaskProject({
  name,
  image,
  origin,
}: {
  name: string;
  image: WorkspaceImage | null;
  origin: TaskOrigin | undefined;
}) {
  return (
    <Badge
      data-task-project=""
      variant="outline"
      className="max-w-full min-w-0 shrink"
      title={origin ? `${name} / ${origin.label}` : name}
    >
      <ProjectImage
        key={image?.source ?? "fallback"}
        {...projectImageProps(image, name)}
        size={16}
      />
      <span className="truncate">{name}</span>
    </Badge>
  );
}

export function TaskOwner({
  agent,
  showAssignment = false,
}: {
  agent: AgentInfo;
  showAssignment?: boolean;
}) {
  const { active } = useAssignment(agent);
  const team = useContext(TeamContext);
  // Only name origins still visible to this account in the selected workspace.
  const start = botStartFor(agent, team?.user, team?.activeTeam?.id);
  const view = team?.data.data;
  const bot = start && view?.bots.find((b) => b.id === start.botId);
  const channel = start && view?.rooms.find((r) => r.kind === "channel" && r.id === start.roomId);
  const provider = agent.providerLabel ?? agentProviderName(agent.provider);
  const owner = agent.personalBot ?? bot;
  const label = owner?.name ?? provider;
  const assigned =
    active &&
    showAssignment &&
    [...(team?.activeTeam ? (view?.bots ?? []) : []), ...(team?.soloData.data?.bots ?? [])].find(
      (b) => b.id === active.botId,
    );
  const origin =
    assigned && assigned.id !== bot?.id
      ? "Assigned to " + assigned.name
      : channel
        ? "#" + channel.name
        : null;
  const details = [label, origin, owner && provider].filter(Boolean).join(" · ");
  return (
    <span data-task-owner="" className="flex min-w-0 items-center gap-ds-2" title={details}>
      <span className="flex shrink-0">
        {owner ? (
          <BotAvatar name={owner.name} appearance={owner.appearance} size={16} />
        ) : (
          <ProviderIcon provider={agent.provider} />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate">{label}</span>
        {origin && <span className="block truncate text-xs text-fg-secondary">{origin}</span>}
      </span>
    </span>
  );
}

export function TaskMachine({ origin }: { origin: TaskOrigin }) {
  return (
    <span className="flex min-w-0 items-center gap-ds-1" title={origin.label}>
      <MachineIcon local={origin.local} icon={origin.icon} className="size-ds-icon-xs shrink-0" />
      <span className="truncate">{origin.label}</span>
    </span>
  );
}

export function OpenTaskChat({ onOpen }: { onOpen: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Open chat"
      title="Open chat"
      onClick={onOpen}
    >
      <ArrowUpRight />
    </Button>
  );
}
