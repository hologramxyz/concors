import { EmptyState } from "@/components/ui/empty-state";
import { useState } from "react";
import { Folder, GitFork, Lock, Monitor, X } from "lucide-react";
import { agentProviderName } from "@concors/protocol";
import type { ChatShare, ChatTurn } from "@concors/api-client";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { ProviderIcon } from "@/agents/provider-icon";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { pickerClass } from "./share-controls";
import { useShareAction } from "./use-share-action";
import type { Sharing } from "./share-types";

interface ForkProps {
  sharing: Sharing;
  source: { kind: "fork"; share: ChatShare; turns: readonly ChatTurn[]; through?: number };
}

const optionClass = "flex min-w-0 items-center gap-ds-2 [&>svg]:shrink-0";
const selectorClass =
  "min-w-0 max-w-full gap-ds-1 border-transparent bg-transparent text-xs hover:bg-fill-hover";

function DestinationPicker({ sharing, source, close }: ForkProps & { close: () => void }) {
  const { share, through } = source;
  // Freeze the selection so incoming replies cannot change the draft while the picker is open.
  const [turns] = useState(() => source.turns.slice(0, through));
  const [machineId, setMachine] = useState(sharing.destinations[0]?.id);
  const [projectId, setProject] = useState<string>();
  const [provider, setProvider] = useState<string>();
  const { busy, error, run } = useShareAction();
  const machine = sharing.destinations.find((m) => m.id === machineId);
  const repo = share.repository;
  const projects =
    machine?.projects.filter((p) => !repo || p.repository?.toLowerCase() === repo.toLowerCase()) ??
    [];
  const project =
    projects.find((p) => p.id === projectId) ??
    (projectId === undefined
      ? repo
        ? projects[0]
        : projects.find((p) => p.id === share.projectId && machineId === share.machineId)
      : undefined);
  const agent =
    provider === undefined
      ? (machine?.agents.find((p) => p === share.provider) ?? machine?.agents[0])
      : machine?.agents.find((p) => p === provider);
  const submit = async () => {
    if (!project || !machine || !agent || !sharing.fork) return;
    await sharing.fork(share, { machineId: machine.id, projectId: project.id, agent }, turns);
    close();
  };
  const ready = !!project && !!agent && !!machine && !!sharing.fork;
  return (
    <div className="flex min-w-0 flex-col gap-ds-3">
      <div className="flex items-center gap-ds-2">
        <Lock className="size-ds-icon-md shrink-0 text-fg-secondary" />
        <h3 className="min-w-0 flex-1 truncate ds-page-title">Private fork</h3>
        <Button variant="ghost" size="icon-sm" aria-label="Cancel" disabled={busy} onClick={close}>
          <X />
        </Button>
      </div>
      <div className="flex items-center gap-ds-2 text-ui">
        <GitFork className="size-ds-icon-sm shrink-0 text-fg-secondary" />
        <span className="truncate" title={share.title}>
          {share.title}
        </span>
      </div>
      {!sharing.destinations.length ? (
        <EmptyState compact role="status" inset="flush" title="Connect a machine to continue" />
      ) : (
        <>
          <div className="flex min-w-0 items-center gap-ds-2">
            <Select
              aria-label="Project"
              className="max-w-full min-w-0 flex-1"
              title={project?.name}
              disabled={busy || !projects.length}
              value={project?.id ?? ""}
              onValueChange={setProject}
            >
              {!project && (
                <SelectOption value="" disabled>
                  {projects.length ? "Choose a project" : "Project unavailable"}
                </SelectOption>
              )}
              {projects.map((p) => (
                <SelectOption key={p.id} value={p.id}>
                  <span className={optionClass}>
                    <Folder className="size-ds-icon-sm text-fg-secondary" />
                    <span className="truncate">{p.name}</span>
                  </span>
                </SelectOption>
              ))}
            </Select>
            <Select
              aria-label="Agent"
              className="max-w-[50%] min-w-0"
              disabled={busy || !machine?.agents.length}
              value={agent ?? ""}
              onValueChange={setProvider}
            >
              {!agent && (
                <SelectOption value="" disabled>
                  {machine?.agents.length ? "Choose an agent" : "Agent unavailable"}
                </SelectOption>
              )}
              {machine?.agents.map((a) => (
                <SelectOption key={a} value={a}>
                  <span className={optionClass}>
                    <ProviderIcon provider={a} size={14} />
                    <span className="truncate">{agentProviderName(a)}</span>
                  </span>
                </SelectOption>
              ))}
            </Select>
          </div>
          {repo && (
            <div className="selectable -mt-ds-2 text-xs wrap-anywhere text-fg-secondary">
              {repo}
            </div>
          )}
          {machine && repo && !projects.length && sharing.clone && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                sharing.clone?.(machine.id, repo);
                close();
              }}
            >
              Clone repository
            </Button>
          )}
        </>
      )}
      <p className="text-xs text-fg-secondary">
        {through !== undefined
          ? "Messages through this reply will open in a private draft. Nothing runs until you send a message."
          : "Only you can see this copy. The original chat stays unchanged."}
      </p>
      {error}
      <div className="flex items-center justify-between gap-ds-2">
        {sharing.destinations.length === 1 && machine ? (
          <span
            className="flex min-w-0 items-center gap-ds-2 text-xs text-fg-secondary"
            title={machine.name}
          >
            <Monitor className="size-ds-icon-sm shrink-0" />
            <span className="truncate">{machine.name}</span>
          </span>
        ) : (
          sharing.destinations.length > 0 && (
            <Select
              aria-label="Machine"
              className={selectorClass}
              title={machine?.name}
              disabled={busy}
              value={machine?.id ?? ""}
              onValueChange={(value) => {
                setMachine(value);
                // Never substitute a different agent for an explicit choice.
                setProject(undefined);
              }}
            >
              {!machine && (
                <SelectOption value="" disabled>
                  Choose machine
                </SelectOption>
              )}
              {sharing.destinations.map((m) => (
                <SelectOption key={m.id} value={m.id}>
                  <span className={optionClass}>
                    <Monitor className="size-ds-icon-sm text-fg-secondary" />
                    <span className="truncate">{m.name}</span>
                  </span>
                </SelectOption>
              ))}
            </Select>
          )
        )}
        <Button
          className="ml-auto"
          disabled={busy || !ready}
          aria-busy={busy}
          onClick={() => void run(submit)}
        >
          {busy ? "Creating…" : "Fork"}
        </Button>
      </div>
    </div>
  );
}

export function ShareDestination(props: ForkProps) {
  const [open, setOpen] = useState(false);
  const inline = props.source.through !== undefined;
  const label = inline ? "Fork from here" : "Fork";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          className={inline ? "size-7 text-fg-secondary" : undefined}
          aria-label={label}
          title={inline ? label : "Fork into a private chat"}
          disabled={!props.source.turns.length}
        >
          <GitFork className="size-ds-icon-xs" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Fork chat"
        align="end"
        className={cn(pickerClass, "w-[calc(var(--ds-layout-reading)/2)] p-ds-4")}
      >
        <DestinationPicker {...props} close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
