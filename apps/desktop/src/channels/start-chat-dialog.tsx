import { useContext, useEffect, useState } from "react";
import {
  ChevronDown,
  Link as LinkIcon,
  MessageSquare,
  MessagesSquare,
  Plus,
  Server,
  X,
} from "lucide-react";
import type { Channel, ShareRole } from "@concors/api-client";
import type { ProviderStatus } from "@concors/protocol";
import { cn } from "cn";
import { ProviderIcon } from "@/agents/provider-icon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { MemberAvatar } from "@/direct-messages/avatars";
import { FileTypeIcon } from "@/files/file-type-icon";
import type { BringItem } from "./start-chat";
import { useStartPlaces } from "./use-start-places";
import { useChannels } from "./use-channels";

/*
 * Start a chat from a thread (or the channel's composer): where it runs, which agent, what to do,
 * what it brings along, and what the channel's people may do with it. Who may start where is the
 * machine's call; this only offers the workspaces it would accept.
 */

export type ChannelRole = Extract<ShareRole, "watch" | "steer"> | "none";

export interface StartChoice {
  projectId: string;
  workspaceName: string;
  provider: string | null;
  text: string;
  bring: BringItem[];
  role: ChannelRole;
}

const ROLES: { role: ChannelRole; label: string; detail: (workspace: string) => string }[] = [
  {
    role: "watch",
    label: "Can watch",
    detail: () => "Read along. They cannot send messages or approve.",
  },
  { role: "steer", label: "Can steer", detail: () => "Also send messages and approve actions." },
  {
    role: "none",
    label: "No access",
    detail: (workspace) =>
      `Only people who can already see ${workspace} can open it. Others see Private chat.`,
  },
];

/** A chip's icon: the thread, a link, a chat, or a file by its type, as in Files & links. */
function BringIcon({ item, className }: { item: BringItem; className: string }) {
  if (item.kind === "file") return <FileTypeIcon path={item.label} className={className} />;
  const Icon = { thread: MessagesSquare, link: LinkIcon, chat: MessageSquare }[item.kind];
  return <Icon className={className} aria-hidden="true" />;
}

export function StartChatDialog({
  channel,
  fromThread,
  machineName,
  options,
  initial,
  onStart,
  onClose,
}: {
  channel: Channel;
  fromThread: boolean;
  machineName: string;
  options: readonly BringItem[];
  initial: readonly BringItem[];
  onStart: (choice: StartChoice) => Promise<void>;
  onClose: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const context = useChannels();
  const places = useStartPlaces();
  const [projectId, setProjectId] = useState(places[0]?.id ?? "");
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [provider, setProvider] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [bring, setBring] = useState<BringItem[]>([...initial]);
  const [role, setRole] = useState<ChannelRole>("watch");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    if (!connection) return;
    void connection
      .requestProvider({ kind: "list" }, crypto.randomUUID())
      .then((result) => {
        if (!current || result.outcome.status === "error") return;
        const installed = result.outcome.providers.filter(
          (p) => p.enabled && p.installed && !p.subscription,
        );
        setProviders(installed);
        setProvider((value) => value ?? installed[0]?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [connection]);
  const place = places.find((p) => p.id === projectId);
  const others = channel.members
    .filter((m) => m.kind === "person" && m.userId !== context?.me.id)
    .slice(0, 4);
  const more = options.filter((o) => !bring.some((b) => b.key === o.key));
  const chosenRole = ROLES.find((r) => r.role === role);
  const start = async () => {
    if (!text.trim() || !place || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onStart({
        projectId: place.id,
        workspaceName: place.name,
        provider,
        text: text.trim(),
        bring,
        role,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start the chat");
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby="start-chat-description">
        <DialogHeader>
          <DialogTitle>Start a chat</DialogTitle>
          <DialogDescription id="start-chat-description">
            {fromThread ? `From a thread in #${channel.name}.` : `From #${channel.name}.`} The agent
            gets only what you bring along, and only what you can see.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <fieldset disabled={busy} className="flex flex-col gap-4 p-1 text-ui">
            <div className="min-w-0 space-y-1.5">
              <span className="block" id="start-chat-where">
                Where
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-labelledby="start-chat-where"
                  className="flex h-8 w-full min-w-0 items-center gap-1.5 rounded-[min(var(--radius-md),12px)] border border-input bg-transparent px-2.5 text-left text-ui dark:bg-input/30"
                >
                  <Server className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">
                    {place ? `${machineName} / ${place.name}` : "Choose a workspace"}
                  </span>
                  <ChevronDown
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-(--radix-dropdown-menu-trigger-width)"
                >
                  <DropdownMenuLabel>{machineName}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={projectId} onValueChange={setProjectId}>
                    {places.map((p) => (
                      <DropdownMenuRadioItem key={p.id} value={p.id}>
                        {p.name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {providers.length > 1 && (
              <div className="min-w-0 space-y-1.5">
                <span className="block">Agent</span>
                <div
                  role="radiogroup"
                  aria-label="Agent"
                  className="inline-flex flex-wrap rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
                >
                  {providers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={provider === p.id}
                      onClick={() => setProvider(p.id)}
                      className={cn(
                        "mobile-hit-area flex h-7 items-center gap-1.5 rounded-md px-2.5 text-ui",
                        provider === p.id
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <ProviderIcon provider={p.id} size={14} />
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label className="block space-y-1.5">
              <span className="block">What should it do?</span>
              <Textarea
                autoFocus
                rows={2}
                maxLength={8000}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="Say what you want done"
              />
            </label>
            <div className="space-y-1.5">
              <span className="block" id="start-chat-bring">
                Bring along
              </span>
              <ul aria-labelledby="start-chat-bring" className="flex flex-wrap gap-1.5">
                {bring.map((item) => {
                  return (
                    <li
                      key={item.key}
                      className="flex h-7 max-w-full items-center gap-1.5 rounded-md bg-muted pr-1 pl-2 text-xs"
                    >
                      <BringIcon item={item} className="size-3.5 shrink-0" />
                      <span className="min-w-0 truncate">{item.label}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${item.label}`}
                        onClick={() => setBring((list) => list.filter((b) => b.key !== item.key))}
                        className="rounded-sm p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <X className="size-3" />
                      </button>
                    </li>
                  );
                })}
                <li>
                  {/* Always here, as in the mockup; it waits while nothing more is left to add. */}
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      disabled={!more.length}
                      title={more.length ? undefined : "Everything here is already brought along"}
                      className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 aria-expanded:bg-muted"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      Add
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-64">
                      {more.map((item) => (
                        <DropdownMenuItem
                          key={item.key}
                          onSelect={() => setBring((list) => [...list, item])}
                        >
                          <BringIcon item={item} className="size-4 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              </ul>
            </div>
            <div className="flex min-h-8 flex-wrap items-center gap-2 border-t pt-3">
              <span className="flex shrink-0 items-center -space-x-1" aria-hidden="true">
                {others.map((m) => (
                  <MemberAvatar
                    key={m.id}
                    member={m}
                    size={20}
                    className="ring-2 ring-background"
                  />
                ))}
              </span>
              <span className="min-w-0 flex-1">People in #{channel.name}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" className="gap-1">
                    {chosenRole?.label}
                    <ChevronDown className="size-3.5" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-72 p-1">
                  <DropdownMenuRadioGroup
                    value={role}
                    onValueChange={(value) => setRole(value as ChannelRole)}
                  >
                    {ROLES.map((r) => (
                      <DropdownMenuRadioItem
                        key={r.role}
                        value={r.role}
                        className="flex-col items-start gap-0.5 py-1.5"
                      >
                        <span className="text-sm font-medium">{r.label}</span>
                        <span className="text-xs text-muted-foreground">
                          {r.detail(place?.name ?? "the workspace")}
                        </span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </fieldset>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void start()}
            disabled={!text.trim() || !place || busy}
          >
            {busy ? "Starting…" : "Start chat"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
