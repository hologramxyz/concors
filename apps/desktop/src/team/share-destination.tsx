import { EmptyState } from "@/components/ui/empty-state";
import { useState } from "react";
import { GitFork, MessageSquare } from "lucide-react";
import { agentProviderName } from "@concors/protocol";
import type { ChatShare, ChatTurn } from "@concors/api-client";
import { Button } from "@/components/ui/button";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { pickerClass } from "./share-controls";
import { useShareAction } from "./use-share-action";
import type { Sharing } from "./share-types";

type Source =
  | { kind: "fork"; share: ChatShare; turns: readonly ChatTurn[]; through?: number }
  | { kind: "thread"; roomId: string; threadId: string; channel: string; context: string };

function DestinationPicker({
  sharing,
  source,
  close,
}: {
  sharing: Sharing;
  source: Source;
  close: () => void;
}) {
  // A later heartbeat can append replies while the picker is open. Submit the
  // exact prefix the reader chose, which the provider revalidates before creating a draft.
  const [prefix] = useState(() =>
    source.kind === "fork" ? source.turns.slice(0, source.through) : [],
  );
  const [machineId, setMachine] = useState(sharing.destinations[0]?.id);
  const [projectId, setProject] = useState<string>();
  const [provider, setProvider] = useState<string>();
  const [context, setContext] = useState(source.kind === "thread" ? source.context : "");
  const [message, setMessage] = useState("");
  const { busy, error, run } = useShareAction();
  const machine = sharing.destinations.find((m) => m.id === machineId);
  const share = source.kind === "fork" ? source.share : null;
  const repo = share?.repository;
  const projects =
    machine?.projects.filter((p) => !repo || p.repository?.toLowerCase() === repo.toLowerCase()) ??
    [];
  const project =
    projects.find((p) => p.id === projectId) ??
    (projectId === undefined
      ? repo
        ? projects[0]
        : share
          ? projects.find((p) => p.id === share.projectId && machineId === share.machineId)
          : projects[0]
      : undefined);
  const agent =
    provider === undefined
      ? (machine?.agents.find((p) => p === share?.provider) ?? machine?.agents[0])
      : machine?.agents.find((p) => p === provider);
  const submit = async () => {
    if (!project || !machine || !agent) return;
    const destination = { machineId: machine.id, projectId: project.id, agent };
    if (source.kind === "fork") {
      if (!sharing.fork) return;
      await sharing.fork(source.share, destination, prefix);
    } else {
      if (!sharing.start || !message.trim()) return;
      await sharing.start(
        source.roomId,
        source.threadId,
        destination,
        context.trim(),
        message.trim(),
      );
    }
    close();
  };
  return (
    <div className={fieldStack}>
      <div>
        <h3 className="font-medium">{share ? "Fork into a private chat" : "Create shared chat"}</h3>
        <p className="mt-ds-1 text-xs text-fg-secondary">
          {source.kind === "thread"
            ? "The first message opens as a draft for you to review before sending. Everyone in #" +
              source.channel +
              " can watch the whole chat, including future messages and tool activity. It runs on your account."
            : source.through !== undefined
              ? "Messages through this reply will open in a private draft. Nothing runs until you send a message."
              : "Your new chat opens with the visible messages as a removable reference. Nothing runs until you send a message."}
        </p>
      </div>
      {!sharing.destinations.length ? (
        <EmptyState compact role="status" inset="flush" title="Connect a machine to continue" />
      ) : (
        <>
          <Field label="Machine">
            <Select
              disabled={busy}
              value={machine?.id ?? ""}
              onValueChange={(value) => {
                setMachine(value);
                // An explicit provider must stay selected, even when the new machine cannot run it.
                setProject(undefined);
              }}
            >
              {sharing.destinations.map((m) => (
                <SelectOption key={m.id} value={m.id}>
                  {m.name}
                </SelectOption>
              ))}
            </Select>
          </Field>
          <Field
            label="Project"
            help={repo && <span className="selectable wrap-anywhere">{repo}</span>}
          >
            <Select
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
                  {p.name}
                </SelectOption>
              ))}
            </Select>
          </Field>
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
          <Field label="Agent">
            <Select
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
                  {agentProviderName(a)}
                </SelectOption>
              ))}
            </Select>
          </Field>
          {source.kind === "thread" && (
            <>
              <Field
                label="Thread context"
                optional
                help="Edit or remove the messages included with your request."
              >
                <Textarea
                  className="selectable max-h-36"
                  value={context}
                  onChange={(e) => setContext(e.currentTarget.value)}
                  disabled={busy}
                />
              </Field>
              <Field label="First message">
                <Textarea
                  className="max-h-36"
                  placeholder="What should the agent do?"
                  value={message}
                  maxLength={4000}
                  onChange={(e) => setMessage(e.currentTarget.value)}
                  disabled={busy}
                />
              </Field>
            </>
          )}
        </>
      )}
      {error}
      <div className="flex justify-end gap-ds-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={busy || !agent || !project || (source.kind === "thread" && !message.trim())}
          onClick={() => void run(submit)}
        >
          {share ? "Fork" : "Create shared chat"}
        </Button>
      </div>
    </div>
  );
}

export function ShareDestination({ sharing, source }: { sharing: Sharing; source: Source }) {
  const [open, setOpen] = useState(false);
  const inline = source.kind === "fork" && source.through !== undefined;
  const label = inline ? "Fork from here" : "Fork";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {source.kind === "thread" ? (
          <Button size="sm" variant="ghost">
            <MessageSquare />
            Create shared chat
          </Button>
        ) : (
          <Button
            size="icon"
            variant="ghost"
            className={inline ? "size-7 text-fg-secondary" : undefined}
            aria-label={label}
            title={inline ? label : "Fork into a private chat"}
            disabled={!source.turns.length}
          >
            <GitFork className="size-ds-icon-xs" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        aria-label={source.kind === "thread" ? "Create shared chat" : "Fork chat"}
        align="end"
        className={pickerClass}
      >
        <DestinationPicker sharing={sharing} source={source} close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
