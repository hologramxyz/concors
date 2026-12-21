import { useRef, useState, type ReactNode } from "react";
import { ChevronRight, EyeOff, Hash, Lock, Plus, X } from "lucide-react";
import { agentProviderName } from "@concors/protocol";
import { cn } from "cn";
import { timelineView } from "@/agents/thinking";
import { TimelineItem } from "@/agents/timeline-item";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ComposerShell } from "@/components/ui/composer-shell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, fieldStack } from "@/components/ui/form-field";
import { PaneHeader, PaneHeaderIcon } from "@/components/ui/pane-header";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PersonAvatar } from "../avatars";
import type { drivenChat } from "./job-fixtures";
import { firstName, type JobChat, type JobPerson } from "./job-model";
import { ChatIcon, chip } from "./job-parts";

/*
 * Mockups of sharing a chat to a channel (docs/bots-chats-and-channels.md, Sharing a chat). Only
 * the host shares, the whole chat becomes viewable by the channel's members, and the channel gets
 * an ordinary message with the chat's card. Two ways in, one outcome: who can see the chat, in its
 * header, and the channel's composer.
 */

export interface Share {
  room: string;
  note: string;
}

/** Who can see the chat, and who is watching it now. */
export interface Sharing {
  room: string;
  watching: JobPerson[];
}

/** What a share asks: where, and a note to go with it. */
export function SharePicker({
  chat,
  rooms,
  room: firstRoom,
  onCancel,
  onShare,
}: {
  chat: JobChat;
  rooms: string[];
  room?: string;
  onCancel?: () => void;
  onShare?: (share: Share) => void;
}) {
  const [room, setRoom] = useState(firstRoom ?? rooms[0] ?? "");
  const [note, setNote] = useState("");
  return (
    <div data-share-picker="" className="flex flex-col gap-ds-4">
      {/* The title says the whole chat, since its earlier turns become visible too. */}
      <h3 className="text-ui font-medium">Share the whole chat to #{room}</h3>
      <div className={fieldStack}>
        <Field label="Channel">
          <Select value={room} onValueChange={setRoom}>
            {rooms.map((r) => (
              <SelectOption key={r} value={r}>
                #{r}
              </SelectOption>
            ))}
          </Select>
        </Field>
        <Field label="Message" optional>
          <Textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={`What should #${room} look at in ${chat.name}?`}
          />
        </Field>
      </div>
      <div className="flex justify-end gap-ds-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" onClick={() => onShare?.({ room, note })}>
          Share
        </Button>
      </div>
    </div>
  );
}

/** The picker in a popover under its trigger. */
function SharePopover({
  chat,
  rooms,
  onShare,
  children,
}: {
  chat: JobChat;
  rooms: string[];
  onShare: (share: Share) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-ds-4">
        <SharePicker
          chat={chat}
          rooms={rooms}
          onCancel={() => setOpen(false)}
          onShare={(share) => {
            setOpen(false);
            onShare(share);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

const visibilityPill =
  "flex shrink-0 items-center gap-ds-2 rounded-ds-pill bg-fill-control px-ds-2 py-0.5 text-xs text-fg-primary outline-none hover:bg-fill-active focus-visible:ring-1 focus-visible:ring-focus";

/**
 * Who can see the chat, in its header, and the one place that changes it. Private, it says
 * "Only you" and opens the share picker. Shared, it names the channel and who is watching now,
 * and its menu stops sharing; forks people made stay theirs.
 */
export function ChatVisibility({
  chat,
  rooms,
  sharing,
  onShare,
  onStop,
}: {
  chat: JobChat;
  rooms: string[];
  sharing: Sharing | null;
  onShare: (share: Share) => void;
  onStop: () => void;
}) {
  if (!sharing)
    return (
      <SharePopover chat={chat} rooms={rooms} onShare={onShare}>
        <button type="button" data-chat-visibility="private" className={visibilityPill}>
          <Lock aria-hidden="true" className="size-ds-icon-xs text-fg-secondary" />
          Only you
        </button>
      </SharePopover>
    );
  return <SharedBadge sharing={sharing} onStop={onStop} />;
}

function SharedBadge({ sharing, onStop }: { sharing: Sharing; onStop: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-shared-badge=""
          data-chat-visibility="shared"
          className={visibilityPill}
        >
          <Hash aria-hidden="true" className="size-ds-icon-xs text-fg-secondary" />
          Shared in #{sharing.room}
          {!!sharing.watching.length && (
            <span className="flex items-center gap-0.5" aria-label="Watching now">
              {sharing.watching.map((person) => (
                <PersonAvatar key={person.id} id={person.id} name={person.name} size={16} />
              ))}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="text-xs font-normal text-fg-secondary">
          {sharing.watching.length
            ? `${sharing.watching.map(firstName).join(" and ")} watching`
            : "Nobody watching"}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onStop}>
          <EyeOff /> Stop sharing
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The host's own chat, in its pane. Who can see it sits in the header, where the chat's other
 * whole-chat facts are; the composer keeps to what the next message does.
 */
export function OwnChat({
  chat,
  project,
  items,
  rooms,
  sharing,
  onShare,
  onStop,
}: {
  chat: JobChat;
  project: string;
  items: typeof drivenChat;
  rooms: string[];
  sharing: Sharing | null;
  onShare: (share: Share) => void;
  onStop: () => void;
}) {
  return (
    <section
      aria-label={chat.name}
      data-own-chat=""
      className="flex h-full min-w-0 flex-1 flex-col bg-surface"
    >
      <PaneHeader>
        <PaneHeaderIcon>
          <ChatIcon chat={chat} />
        </PaneHeaderIcon>
        <h2 className="min-w-0 flex-1 truncate text-ui">{chat.name}</h2>
        <span className="mr-ds-2 shrink-0 text-xs text-fg-secondary">{project}</span>
        <span className="mr-ds-1 flex">
          <ChatVisibility
            chat={chat}
            rooms={rooms}
            sharing={sharing}
            onShare={onShare}
            onStop={onStop}
          />
        </span>
      </PaneHeader>
      <div
        aria-label="Chat history"
        tabIndex={0}
        className="chat-scroll selectable min-h-0 flex-1 space-y-ds-4 overflow-y-auto px-ds-gutter py-ds-group"
      >
        {timelineView(items).map((entry) => (
          <TimelineItem
            key={entry.id}
            item={entry}
            live={entry.status === "running"}
            animate={false}
          />
        ))}
      </div>
      <div className="px-ds-gutter pb-ds-group">
        <ComposerShell
          sendLabel="Send"
          canSend={false}
          controls={
            <span className="px-ds-2 text-xs text-fg-secondary">
              {agentProviderName(chat.provider)}
            </span>
          }
        >
          <textarea
            aria-label="Message"
            placeholder="Ask for changes"
            className="ds-composer-text w-full resize-none bg-transparent outline-none placeholder:text-fg-secondary"
          />
        </ComposerShell>
      </div>
    </section>
  );
}

/**
 * A chat in a channel: one line, live, opening the chat beside the channel. After the host stops
 * sharing it, it says so and opens nothing.
 */
export function ChatCard({
  chat,
  host,
  viewer,
  stopped = false,
  onOpen,
}: {
  chat: JobChat;
  host: JobPerson;
  /** Whether the person looking is someone other than the host. */
  viewer: boolean;
  stopped?: boolean;
  onOpen?: () => void;
}) {
  if (stopped)
    return (
      <div data-chat-card="stopped" className={cn(chip, "hover:bg-fill-control")}>
        <EyeOff aria-hidden="true" className="size-ds-icon-xs shrink-0 text-fg-secondary" />
        <span className="truncate text-fg-secondary">{chat.name} is no longer shared</span>
      </div>
    );
  return (
    <button type="button" data-chat-card={chat.status} className={chip} onClick={onOpen}>
      <ChatIcon chat={chat} />
      <span className="truncate font-medium">{chat.name}</span>
      <span className="min-w-0 truncate text-xs text-fg-secondary">{chat.activity}</span>
      {viewer && (
        <span className="flex shrink-0 items-center gap-ds-1 text-xs text-fg-secondary">
          <PersonAvatar id={host.id} name={host.name} size={16} />
          {firstName(host)}
        </span>
      )}
      <ChevronRight aria-hidden="true" className="size-ds-icon-xs shrink-0 text-fg-secondary" />
    </button>
  );
}

/**
 * The channel's composer, able to carry a chat: + → Share a chat lists this person's own chats,
 * live first, and the chosen one waits above the text as the link a message would unfurl into.
 */
export function ChannelComposer({
  room,
  chats,
  onSend,
}: {
  room: string;
  chats: { chat: JobChat; project: string }[];
  onSend: (message: { text: string; chat: JobChat | null }) => void;
}) {
  const [text, setText] = useState("");
  const [attached, setAttached] = useState<JobChat | null>(null);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const live = (chat: JobChat) =>
    chat.status === "working" || chat.status === "needs_input" || chat.status === "starting";
  const sorted = [...chats].sort((a, b) => Number(live(b.chat)) - Number(live(a.chat)));
  const send = () => {
    if (!text.trim() && !attached) return;
    onSend({ text: text.trim(), chat: attached });
    setText("");
    setAttached(null);
  };
  return (
    <ComposerShell
      sendLabel="Send"
      canSend={!!text.trim() || !!attached}
      onSend={send}
      controls={
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Add">
              <Plus />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side="top"
            align="start"
            className="w-80 p-ds-2"
            // Picking a chat leads to writing the message about it, not back to the + button.
            onCloseAutoFocus={(event) => {
              if (!attached) return;
              event.preventDefault();
              input.current?.focus();
            }}
          >
            <p className="px-ds-2 pt-ds-1 pb-ds-2 text-xs font-medium text-fg-secondary">
              Share a chat
            </p>
            {!sorted.length && (
              <div className="px-ds-2">
                <EmptyState compact inset="flush" title="No chats to share" />
              </div>
            )}
            <ul aria-label="Your chats" className="flex flex-col">
              {sorted.map(({ chat, project }) => (
                <li key={chat.id}>
                  <button
                    type="button"
                    className="flex min-h-(--ds-size-row) w-full items-center gap-ds-2 rounded-ds-sm px-ds-2 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
                    onClick={() => {
                      setAttached(chat);
                      setOpen(false);
                    }}
                  >
                    <ChatIcon chat={chat} />
                    <span className="min-w-0 flex-1 truncate">{chat.name}</span>
                    <span className="shrink-0 text-xs text-fg-secondary">{project}</span>
                  </button>
                </li>
              ))}
            </ul>
          </PopoverContent>
        </Popover>
      }
    >
      {attached && (
        <div className="flex pb-ds-2">
          <span data-composer-chat="" className={cn(chip, "pr-ds-1 hover:bg-fill-control")}>
            <ChatIcon chat={attached} />
            <span className="truncate font-medium">{attached.name}</span>
            <span className="shrink-0 text-xs text-fg-secondary">Whole chat, live</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Remove chat"
              onClick={() => setAttached(null)}
            >
              <X />
            </Button>
          </span>
        </div>
      )}
      <textarea
        ref={input}
        aria-label={`Message #${room}`}
        placeholder={`Message #${room}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            send();
          }
        }}
        className="ds-composer-text w-full resize-none bg-transparent outline-none placeholder:text-fg-secondary"
      />
    </ComposerShell>
  );
}
