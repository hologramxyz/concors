import { EmptyState } from "@/components/ui/empty-state";
import { useState, type ReactNode } from "react";
import { ChevronRight, Eye, EyeOff, GitFork, Lock, MessageSquare, Plus, X } from "lucide-react";
import type { ChatShare } from "@concors/api-client";
import { useShareAction } from "./use-share-action";
import { ProviderIcon } from "@/agents/provider-icon";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useFleet } from "@/machines/fleet-context";
import { ChannelName } from "./channel-name";
import { useAudience, useSharing } from "./sharing";
import type { ShareChoice, Sharing } from "./share-types";

import { stateLabel } from "./share-choices";

const disclosure =
  "Members can read the entire history and future messages, see tool activity and make private forks. Tool summaries omit inputs and outputs.";
export const pickerClass =
  "w-[336px] max-w-[calc(100vw-24px)] max-h-(--radix-popover-content-available-height) overflow-y-auto";

function ShareForm({
  sharing,
  chat,
  close,
}: {
  sharing: Sharing;
  chat: ShareChoice;
  close: () => void;
}) {
  const channels = sharing.channels.filter((c) => !chat.roomId || c.id === chat.roomId);
  const [roomId, setRoomId] = useState(channels[0]?.id ?? "");
  const [note, setNote] = useState("");
  const { busy, error, run } = useShareAction();
  const channel = channels.find((c) => c.id === roomId);
  return (
    <div className={fieldStack}>
      <h3 className="font-medium">Share the whole chat</h3>
      <Field label="Channel" help={disclosure}>
        <Select value={roomId} onValueChange={setRoomId} disabled={busy}>
          {channels.map((c) => (
            <SelectOption key={c.id} value={c.id}>
              <ChannelName channel={c} />
            </SelectOption>
          ))}
        </Select>
      </Field>
      <Field label="Message" optional>
        <Textarea
          value={note}
          disabled={busy}
          maxLength={2000}
          onChange={(e) => setNote(e.currentTarget.value)}
          placeholder="What should people look at?"
        />
      </Field>
      {error}
      <div className="flex justify-end gap-ds-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={busy || !channel}
          onClick={() =>
            void run(async () => {
              await sharing.share(chat, roomId, note.trim());
              close();
            })
          }
        >
          Share
        </Button>
      </div>
    </div>
  );
}

export function ChatVisibility({
  sessionId,
  machine,
  sharedOnly = false,
}: {
  sessionId: string;
  machine?: string | undefined;
  sharedOnly?: boolean;
}) {
  const sharing = useSharing();
  const focused = useFleet()?.focused;
  const machineId = machine ?? focused;
  const [open, setOpen] = useState(false);
  const { busy, error, run } = useShareAction();
  const shared = useAudience(machineId, sessionId);
  if (!machineId) return null;
  if (!shared)
    return (
      <span className="text-xs text-fg-secondary">
        {shared === null ? "Sharing unavailable" : "Checking sharing…"}
      </span>
    );
  if (sharedOnly && !shared.length) return null;
  const chat = sharing?.chats.find((c) => c.machineId === machineId && c.sessionId === sessionId);
  const source = !sharedOnly && sharing?.source?.(machineId, sessionId);
  const first = shared[0];
  const visible =
    shared.length > 1
      ? "Shared in " + shared.length + " channels"
      : first
        ? "Shared in " + first.label
        : "Only you";
  return (
    <>
      {sharing && source && !source.revoked && (
        <Button
          size="sm"
          variant="ghost"
          className="max-w-[26%] min-w-0"
          onClick={() => sharing.select(source.id)}
        >
          <GitFork />
          <span className="truncate">Forked from {source.title}</span>
        </Button>
      )}
      {(first ||
        (chat &&
          sharing &&
          sharing.channels.some((c) => !chat.roomId || chat.roomId === c.id))) && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="ghost" className="max-w-[40%] min-w-0" title={visible}>
              {first ? <Eye /> : <Lock />}
              <span className="truncate">{visible}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" aria-label="Chat visibility" className={pickerClass}>
            {first ? (
              <div className={fieldStack}>
                <h3 className="font-medium">Shared live</h3>
                <p className="text-xs text-fg-secondary">
                  New messages are visible to these channels even if you switch workspaces.
                </p>
                {shared.map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-ds-2">
                    <span className="truncate">{s.label}</span>
                    {s.stop && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await s.stop?.();
                            setOpen(false);
                          })
                        }
                      >
                        Stop sharing
                      </Button>
                    )}
                  </div>
                ))}
                {first.stop && (
                  <p className="text-xs text-fg-secondary">
                    Stopping access leaves the channel message and any private forks in place.
                  </p>
                )}
                {error}
              </div>
            ) : (
              sharing &&
              chat && <ShareForm sharing={sharing} chat={chat} close={() => setOpen(false)} />
            )}
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}

export interface ChatAttachment {
  chats: ShareChoice[];
  selected: ShareChoice | undefined;
  choose: (chat: ShareChoice | undefined) => void;
}

export function AttachChat({
  attachment,
  disabled,
  focus,
}: {
  attachment: ChatAttachment;
  disabled: boolean;
  focus: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const matches = attachment.chats.filter((chat) =>
    [chat.title, chat.projectName].some((value) => value.toLowerCase().includes(term)),
  );
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setQuery("");
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Share a chat"
          title="Share a chat"
          disabled={disabled}
        >
          <Plus />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className={pickerClass}
        aria-label="Share a chat"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focus();
        }}
      >
        <h3 className="mb-ds-2 font-medium">Share a chat</h3>
        {(attachment.chats.length > 1 || query) && (
          <Input
            type="search"
            size="lg"
            className="mb-ds-2"
            aria-label="Search chats and projects"
            placeholder="Search chats and projects"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        )}
        <div className="max-h-[50dvh] overflow-y-auto">
          {!matches.length && (
            <EmptyState
              compact
              role="status"
              inset="flush"
              title={term ? "No matching chats" : "No other chats available to share"}
            />
          )}
          {matches.map((chat) => (
            <button
              key={JSON.stringify([chat.machineId, chat.sessionId])}
              type="button"
              className="flex min-h-(--ds-size-touch) w-full items-center gap-ds-2 rounded-ds-sm p-ds-2 text-left outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
              onClick={() => {
                attachment.choose(chat);
                setOpen(false);
              }}
            >
              <span className="shrink-0 text-fg-secondary">
                {chat.provider ? (
                  <ProviderIcon provider={chat.provider} />
                ) : (
                  <MessageSquare className="size-ds-icon-md" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">{chat.title}</span>
                <span className="block truncate text-xs text-fg-secondary">{chat.projectName}</span>
              </span>
              <span className="text-xs text-fg-secondary">{stateLabel(chat.status)}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function AttachedChat({
  chat,
  remove,
  disabled,
}: {
  chat: ShareChoice;
  remove: () => void;
  disabled: boolean;
}) {
  return (
    <div className="mb-ds-2 min-w-0 max-sm:px-ds-3 max-sm:pt-ds-2">
      <div className="inline-flex max-w-full items-center gap-ds-2 rounded-ds-md bg-fill-control pl-ds-2">
        <Eye className="size-ds-icon-sm shrink-0" />
        <span className="truncate">{chat.title}</span>
        <span className="shrink-0 text-xs text-fg-secondary">Whole chat, live</span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Remove chat"
          disabled={disabled}
          onClick={remove}
        >
          <X />
        </Button>
      </div>
      <p className="mt-ds-1 text-xs text-fg-secondary">{disclosure}</p>
    </div>
  );
}

const chip =
  "inline-flex min-h-(--ds-size-control) max-w-full items-center gap-ds-2 rounded-ds-pill bg-fill-control px-ds-3 text-ui";
export function ShareCard({
  share,
  host,
  onOpen,
}: {
  share: ChatShare;
  host: ReactNode;
  onOpen: () => void;
}) {
  if (share.revoked)
    return (
      <div className={chip + " text-fg-secondary"} data-chat-card="stopped">
        <EyeOff className="size-ds-icon-sm shrink-0" />
        <span className="truncate">{share.title || "This chat"} is no longer shared</span>
      </div>
    );
  return (
    <button
      type="button"
      data-chat-card={share.status}
      onClick={onOpen}
      className={
        chip + " outline-none hover:bg-fill-active focus-visible:ring-1 focus-visible:ring-focus"
      }
    >
      <MessageSquare className="size-ds-icon-sm shrink-0 text-fg-secondary" />
      <span className="truncate font-medium">{share.title}</span>
      <span className="shrink-0 text-xs text-fg-secondary">{stateLabel(share.status)}</span>
      {host && <span className="truncate text-xs text-fg-secondary">{host}</span>}
      <ChevronRight className="size-ds-icon-xs shrink-0 text-fg-secondary" />
    </button>
  );
}
