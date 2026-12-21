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

export function TaskOwner({ agent }: { agent: AgentInfo }) {
  const label = agent.personalBot?.name ?? agent.providerLabel ?? agentProviderName(agent.provider);
  return (
    <span data-task-owner="" className="flex min-w-0 items-center gap-ds-2" title={label}>
      <span className="flex shrink-0">
        {agent.personalBot ? (
          <BotAvatar
            name={agent.personalBot.name}
            appearance={agent.personalBot.appearance}
            size={16}
          />
        ) : (
          <ProviderIcon provider={agent.provider} />
        )}
      </span>
      <span className="truncate">{label}</span>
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
