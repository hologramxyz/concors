import { useState } from "react";
import { GitFork, SquareTerminal, X } from "lucide-react";
import { agentProviderName, type AgentProviderId } from "@concors/protocol";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Field, fieldStack } from "@/components/ui/form-field";
import { PaneHeader, PaneHeaderIcon } from "@/components/ui/pane-header";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { ComposerShell } from "@/components/ui/composer-shell";
import { PersonAvatar } from "../avatars";
import { rileyMachines } from "./job-fixtures";
import { firstName, type ForkMachine, type Job, type JobChat } from "./job-model";
import { ChatIcon, chip } from "./job-parts";

/*
 * Mockup of forking a teammate's chat (docs/bots-chats-and-channels.md, Watching and forking).
 * A fork runs on the viewer's machine and account, so it asks where: the machine (this one
 * first), the project there that is a clone of the same repository, and the agent. Nothing but
 * the visible turns comes along, as a reference the viewer's first message carries.
 */

export interface ForkChoice {
  machine: ForkMachine;
  /** A project on that machine, or null to clone the chat's repository there first. */
  project: ForkMachine["projects"][number] | null;
  agent: AgentProviderId;
}

/** What a machine offers for this chat: the project with the same repository, and the agent. */
function defaults(machine: ForkMachine, chat: JobChat) {
  const match = machine.projects.find((project) => project.repo === chat.repo);
  const agent = machine.agents.includes(chat.provider) ? chat.provider : machine.agents[0];
  return { match, project: match?.id ?? "", agent: agent ?? chat.provider };
}

const CLONE = "clone";

/**
 * Where the fork goes. With the repository on this machine, every field is already right and
 * Fork is one click. Without it, the project is left for the person to choose, with cloning the
 * repository first among the choices.
 */
export function ForkPicker({
  chat,
  machines = rileyMachines,
  machine: firstMachine,
  onCancel,
  onFork,
}: {
  chat: JobChat;
  machines?: ForkMachine[];
  /** The machine chosen at first; the current one when absent. */
  machine?: string;
  onCancel?: () => void;
  onFork?: (choice: ForkChoice) => void;
}) {
  const initial =
    machines.find((m) => m.id === firstMachine) ?? machines.find((m) => m.current) ?? machines[0];
  const [machineId, setMachineId] = useState(initial?.id ?? "");
  const machine = machines.find((m) => m.id === machineId) ?? initial;
  const start = machine ? defaults(machine, chat) : undefined;
  const [project, setProject] = useState(start?.project ?? "");
  const [agent, setAgent] = useState<string>(start?.agent ?? chat.provider);
  if (!machine || !start) return null;
  const choose = (id: string) => {
    const next = machines.find((m) => m.id === id);
    if (!next) return;
    const picked = defaults(next, chat);
    setMachineId(id);
    setProject(picked.project);
    setAgent(picked.agent);
  };
  const fork = () =>
    onFork?.({
      machine,
      project: machine.projects.find((p) => p.id === project) ?? null,
      agent: agent as AgentProviderId,
    });
  return (
    <div data-fork-picker="" className="flex flex-col gap-ds-4">
      <h3 className="text-ui font-medium">Fork to your machine</h3>
      <div className={fieldStack}>
        <Field label="Machine">
          <Select value={machineId} onValueChange={choose}>
            {machines.map((m) => (
              <SelectOption key={m.id} value={m.id}>
                {m.name}
              </SelectOption>
            ))}
          </Select>
        </Field>
        <Field
          label="Project"
          help={!start.match && chat.repo ? `${chat.repo} isn’t on ${machine.name}` : undefined}
        >
          {/* Nothing chosen shows the placeholder; the select's "" is an option of its own. */}
          <Select
            key={machineId}
            {...(project ? { value: project } : {})}
            onValueChange={setProject}
            placeholder="Choose a project"
          >
            {!start.match && chat.repo && (
              <SelectOption value={CLONE}>Clone {chat.repo}</SelectOption>
            )}
            {machine.projects.map((p) => (
              <SelectOption key={p.id} value={p.id}>
                {p.name}
              </SelectOption>
            ))}
          </Select>
        </Field>
        <Field label="Agent">
          <Select value={agent} onValueChange={setAgent}>
            {machine.agents.map((id) => (
              <SelectOption key={id} value={id}>
                {agentProviderName(id)}
              </SelectOption>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex justify-end gap-ds-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" disabled={!project} onClick={fork}>
          Fork
        </Button>
      </div>
    </div>
  );
}

/** Fork at the foot of a teammate's chat, opening the picker above it. */
export function ForkButton({
  chat,
  host,
  primary,
  onFork,
}: {
  chat: JobChat;
  host: Job["host"];
  primary: boolean;
  onFork?: ((choice: ForkChoice) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={primary ? "default" : "outline"}
          aria-label="Fork"
          title={`Fork ${firstName(host)}’s chat`}
        >
          <GitFork />
          Fork
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-80 p-ds-4">
        <ForkPicker
          chat={chat}
          onCancel={() => setOpen(false)}
          onFork={(choice) => {
            setOpen(false);
            onFork?.(choice);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The new chat on the viewer's machine, before its first message. It says where it came from; the
 * teammate's turns wait in the composer as a reference the person can remove, and their first
 * message says what to try.
 */
export function ForkedChat({
  chat,
  host,
  choice,
}: {
  chat: JobChat;
  host: Job["host"];
  choice: ForkChoice;
}) {
  const [reference, setReference] = useState(true);
  const name = `${chat.name} (fork)`;
  return (
    <section
      aria-label={name}
      data-forked-chat=""
      className="flex h-full min-w-0 flex-1 flex-col bg-surface"
    >
      <PaneHeader>
        <PaneHeaderIcon>
          <ChatIcon chat={{ ...chat, name, provider: choice.agent, status: "idle" }} />
        </PaneHeaderIcon>
        <h2 className="min-w-0 flex-1 truncate text-ui">{name}</h2>
        {/* Where it came from, at the header's end: the project and machine are in the sidebar. */}
        <button
          type="button"
          role="link"
          data-forked-from=""
          title={`Forked from ${firstName(host)}’s chat`}
          className="mr-ds-1 flex shrink-0 items-center gap-ds-1 rounded-ds-sm px-ds-1 text-xs text-fg-secondary outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
        >
          <GitFork aria-hidden="true" className="size-ds-icon-xs" />
          Forked from
          <PersonAvatar id={host.id} name={host.name} size={16} />
          <span className="text-fg-primary">{firstName(host)}’s chat</span>
        </button>
      </PaneHeader>
      <div className="min-h-0 flex-1" />
      <div className="px-ds-gutter pb-ds-group">
        <ComposerShell
          sendLabel="Send"
          canSend={false}
          controls={
            <span className="px-ds-2 text-xs text-fg-secondary">
              {agentProviderName(choice.agent)}
            </span>
          }
        >
          {reference && (
            <div className="flex pb-ds-2">
              <span data-fork-reference="" className={cn(chip, "pr-ds-1 hover:bg-fill-control")}>
                <SquareTerminal
                  aria-hidden="true"
                  className="size-ds-icon-xs shrink-0 text-fg-secondary"
                />
                <span className="truncate font-medium">{chat.name}</span>
                {chat.turns && (
                  <span className="shrink-0 text-xs text-fg-secondary">{chat.turns} turns</span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Remove reference"
                  onClick={() => setReference(false)}
                >
                  <X />
                </Button>
              </span>
            </div>
          )}
          <textarea
            aria-label="Message"
            placeholder="What should it try?"
            className="ds-composer-text w-full resize-none bg-transparent outline-none placeholder:text-fg-secondary"
          />
        </ComposerShell>
      </div>
    </section>
  );
}
