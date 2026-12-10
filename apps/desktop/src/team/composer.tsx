import { useRef, useState } from "react";
import type { TeamView } from "@concors/api-client";
import type { WorkspaceProject } from "@concors/protocol";
import { ArrowUp, AtSign, Check, ChevronDown, Cpu, FolderOpen } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BotAvatar, PersonAvatar } from "./avatars";

interface Candidate {
  kind: "bot" | "person";
  id: string;
  name: string;
  detail: string;
}

/**
 * The message box of a team conversation, laid out as a chat's composer. Typing `@` lists the
 * bots and people in the room. When the room has bots, the person can choose one of their own
 * workspaces: a bot they mention may then work there, on their machine only.
 */
export function TeamComposer({
  room,
  view,
  user,
  projects,
  project,
  onProject,
  model,
  models,
  onModel,
  draft,
  onDraft,
  pending,
  onSend,
  placeholder,
}: {
  room: TeamView["rooms"][number];
  view: TeamView;
  user: string | null;
  projects: WorkspaceProject[];
  project: WorkspaceProject | undefined;
  onProject: (id: string) => void;
  model?: string | undefined;
  models?: string[] | undefined;
  onModel?: ((model: string) => void) | undefined;
  draft: string;
  onDraft: (text: string) => void;
  pending: boolean;
  onSend: () => void;
  placeholder: string;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const candidates: Candidate[] = [
    ...view.bots
      .filter((b) => room.bots.includes(b.id))
      .map((b) => ({ kind: "bot" as const, id: b.id, name: b.name, detail: b.instructions })),
    ...view.members
      .filter((m) => m.id !== user && room.people.includes(m.id))
      .map((m) => ({ kind: "person" as const, id: m.id, name: m.name, detail: "" })),
  ];
  const match = /(^|\s)@([\w-]*)$/.exec(draft.slice(0, caret));
  const query = match && dismissed !== draft ? (match[2] ?? "").toLowerCase() : null;
  const options =
    query === null
      ? []
      : candidates.filter((c) => c.name.toLowerCase().startsWith(query)).slice(0, 6);
  const choose = (c: Candidate) => {
    const before = draft.slice(0, caret).replace(/@([\w-]*)$/, "@" + c.name.split(/\s+/)[0] + " ");
    const next = before + draft.slice(caret);
    onDraft(next);
    setDismissed(next);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(before.length, before.length);
      setCaret(before.length);
    });
  };
  const sync = () => setCaret(input.current?.selectionStart ?? draft.length);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
      className="relative rounded-xl border bg-card shadow-xs"
    >
      {options.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention"
          className="absolute bottom-full left-0 z-20 mb-2 w-80 rounded-xl border bg-popover p-1 shadow-lg"
        >
          {options.map((c, i) => (
            <button
              key={c.kind + c.id}
              type="button"
              role="option"
              aria-selected={i === Math.min(active, options.length - 1)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(c)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-ui",
                i === Math.min(active, options.length - 1) && "bg-muted",
              )}
            >
              {c.kind === "bot" ? (
                <BotAvatar name={c.name} size={20} />
              ) : (
                <PersonAvatar id={c.id} name={c.name} size={20} />
              )}
              <span className="font-medium">{c.kind === "bot" ? "@" + c.name : c.name}</span>
              {c.detail && (
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {c.detail}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={input}
        aria-label="Message"
        rows={1}
        maxLength={4000}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => {
          onDraft(e.target.value);
          setCaret(e.target.selectionStart);
          setActive(0);
          e.target.style.height = "auto";
          e.target.style.height = Math.min(e.target.scrollHeight, 200) + "px";
        }}
        onSelect={sync}
        onClick={sync}
        onKeyDown={(e) => {
          if (options.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive(
                (a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length,
              );
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              const option = options[Math.min(active, options.length - 1)];
              if (option) choose(option);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setDismissed(draft);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSend();
          }
        }}
        className="block max-h-[200px] min-h-[52px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1.5 text-[14.5px] outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center gap-1 px-2 pb-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Mention an agent or person"
          onClick={() => {
            const next = draft + (draft && !draft.endsWith(" ") ? " @" : "@");
            onDraft(next);
            setDismissed(null);
            setCaret(next.length);
            requestAnimationFrame(() => input.current?.focus());
          }}
        >
          <AtSign />
        </Button>
        {room.bots.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Workspace for this message"
                className="text-muted-foreground"
              >
                <FolderOpen />
                {project ? project.name : "No workspace"}
                <ChevronDown className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                Bots you mention can work in this workspace, on this machine, with your accounts.
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onProject("")}>
                <Check className={cn("size-4", project && "invisible")} />
                No workspace
              </DropdownMenuItem>
              {projects.map((p) => (
                <DropdownMenuItem key={p.id} onSelect={() => onProject(p.id)}>
                  <Check className={cn("size-4", project?.id !== p.id && "invisible")} />
                  {p.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <span className="flex-1" />
        {model && models && models.length > 0 && onModel && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Agent model"
                className="max-w-44 text-muted-foreground"
              >
                <Cpu />
                <span className="truncate font-mono text-xs">
                  {model.includes("/") ? model.slice(model.indexOf("/") + 1) : model}
                </span>
                <ChevronDown className="size-3 shrink-0" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                Model for this agent
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {models.map((m) => (
                <DropdownMenuItem key={m} onSelect={() => onModel(m)}>
                  <Check className={cn("size-4", m !== model && "invisible")} />
                  <span className="truncate font-mono text-xs">{m}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button
          type="submit"
          size="icon-sm"
          aria-label="Send message"
          disabled={!draft.trim() || pending}
        >
          <ArrowUp />
        </Button>
      </div>
    </form>
  );
}
