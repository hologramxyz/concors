import { EmptyState } from "@/components/ui/empty-state";
import { useContext, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Eye, EyeOff, GitFork, Lock, MessageSquare, Plus, X } from "lucide-react";
import type { ChatShare, ShareAccess } from "@concors/api-client";
import { useShareAction } from "./use-share-action";
import { ProviderIcon } from "@/agents/provider-icon";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CompactLayoutContext } from "@/components/compact-layout";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ChannelName } from "./channel-name";
import { BotAvatar, PersonAvatar } from "./avatars";
import type { Audience } from "./sharing";
import { audienceSummary, useChatAccess } from "./chat-access";
import type { ShareChoice, ShareRecipient, Sharing } from "./share-types";

import { stateLabel } from "./share-choices";

const disclosure =
  "Anyone with access reads the entire history and future messages, sees tool activity and can make private forks. Tool summaries omit inputs and outputs.";
export const pickerClass =
  "w-[336px] max-w-[calc(100vw-24px)] max-h-(--radix-popover-content-available-height) overflow-y-auto";
const rowClass =
  "flex min-h-(--ds-size-menu-item) w-full items-center gap-ds-2 rounded-ds-sm px-ds-2 text-left outline-none hover:bg-fill-hover focus-visible:bg-fill-hover disabled:cursor-default disabled:text-fg-tertiary disabled:hover:bg-transparent";
const accessLabel = { read: "Can read", steer: "Can steer" } as const;

type Pick =
  | { kind: "channel"; id: string; channel: Sharing["channels"][number] }
  | (ShareRecipient & { channel?: undefined });

function PickMark({ pick }: { pick: Pick }) {
  if (pick.kind === "channel") return null;
  return pick.kind === "bot" ? (
    <BotAvatar name={pick.name} appearance={pick.appearance} size={16} />
  ) : (
    <PersonAvatar id={pick.id} name={pick.name} image={pick.image} size={16} />
  );
}

function PickName({ pick }: { pick: Pick }) {
  return pick.channel ? <ChannelName channel={pick.channel} /> : <>{pick.name}</>;
}

function AccessSelect({
  value,
  onChange,
  disabled,
  label,
  stop,
}: {
  value: ShareAccess;
  onChange: (value: ShareAccess | "stop") => void;
  disabled: boolean;
  label: string;
  stop?: boolean;
}) {
  return (
    <Select
      aria-label={label}
      className="w-auto shrink-0"
      value={value}
      disabled={disabled}
      onValueChange={(next) => onChange(next === "steer" || next === "stop" ? next : "read")}
    >
      <SelectOption value="read">{accessLabel.read}</SelectOption>
      <SelectOption value="steer">{accessLabel.steer}</SelectOption>
      {stop && <SelectOption value="stop">Stop sharing</SelectOption>}
    </Select>
  );
}

/** One field for channels, people and bots: a bot is given a chat the way a teammate is. */
function ShareForm({
  sharing,
  chat,
  taken,
  close,
}: {
  sharing: Sharing;
  chat: ShareChoice;
  /** Who already has the chat, left out of the list. */
  taken: readonly Audience[];
  close: () => void;
}) {
  const has = (kind: string, id: string) =>
    taken.some((a) => a.to?.kind === kind && a.to.id === id);
  const picks: Pick[] = [
    ...sharing.channels
      .filter((c) => (!chat.roomOnly || c.id === chat.roomId) && !has("channel", c.id))
      .map((channel) => ({ kind: "channel" as const, id: channel.id, channel })),
    ...(chat.roomOnly ? [] : (sharing.recipients ?? []).filter((r) => !has(r.kind, r.id))),
  ];
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Pick>();
  const [access, setAccess] = useState<ShareAccess>("read");
  const [note, setNote] = useState("");
  const { busy, error, run } = useShareAction();
  const term = query.trim().toLowerCase();
  const matches = picks.filter((p) =>
    (p.channel ? p.channel.name : p.name).toLowerCase().includes(term),
  );
  const groups = (
    [
      ["channel", "Channels"],
      ["person", "People"],
      ["bot", "Bots"],
    ] as const
  ).map(([kind, title]) => ({ title, rows: matches.filter((p) => p.kind === kind) }));
  // An older machine shares a bot-started chat only with the channel that asked for it.
  const add = chat.roomOnly ? "Add the channel" : "Add people, bots or channels";
  const submit = () => {
    if (!picked) return;
    void run(async () => {
      await sharing.share(
        chat,
        { kind: picked.kind, id: picked.id },
        picked.kind === "channel" ? "read" : access,
        note.trim(),
      );
      close();
    });
  };
  return (
    <div className={fieldStack}>
      <h3 className="font-medium">Share the whole chat</h3>
      {picked ? (
        <>
          <div className="flex items-center gap-ds-2">
            <span className="inline-flex min-w-0 flex-1 items-center gap-ds-2 rounded-ds-md bg-fill-control pl-ds-2">
              <PickMark pick={picked} />
              <span className="min-w-0 flex-1 truncate">
                <PickName pick={picked} />
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={busy}
                aria-label="Choose someone else"
                title="Choose someone else"
                onClick={() => setPicked(undefined)}
              >
                <X />
              </Button>
            </span>
            {picked.kind === "channel" ? (
              <span className="shrink-0 text-xs text-fg-secondary">{accessLabel.read}</span>
            ) : (
              <AccessSelect
                label={"Access for " + picked.name}
                value={access}
                disabled={busy}
                onChange={(next) => next !== "stop" && setAccess(next)}
              />
            )}
          </div>
          <Field
            label="Message"
            optional
            help={
              picked.kind === "bot" && access === "steer"
                ? picked.name +
                  " works in this chat until it is done or you reply. It stops at $5.00 of bot credits. Coding agent usage is separate."
                : access === "steer" && picked.kind === "person"
                  ? picked.name + " can send messages into this chat. " + disclosure
                  : disclosure
            }
          >
            <Textarea
              value={note}
              disabled={busy}
              maxLength={2000}
              onChange={(e) => setNote(e.currentTarget.value)}
              placeholder={
                picked.kind === "bot" && access === "steer"
                  ? "What should it do?"
                  : "What should people look at?"
              }
            />
          </Field>
          {error}
          <div className="flex justify-end gap-ds-2">
            <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button size="sm" disabled={busy} onClick={submit}>
              Share
            </Button>
          </div>
        </>
      ) : (
        <div>
          <Input
            type="search"
            size="lg"
            autoFocus
            aria-label={add}
            placeholder={add}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
          <div className="mt-ds-2 max-h-[40dvh] overflow-y-auto">
            {!matches.length && (
              <EmptyState
                compact
                role="status"
                inset="flush"
                title={term ? "No one by that name" : "No one else to share with"}
              />
            )}
            {groups.map(
              (group) =>
                group.rows.length > 0 && (
                  <div key={group.title} role="group" aria-label={group.title}>
                    <p className="px-ds-2 py-ds-1 text-xs text-fg-secondary">{group.title}</p>
                    {group.rows.map((pick) => (
                      <button
                        key={pick.kind + pick.id}
                        type="button"
                        className={rowClass}
                        disabled={!pick.channel && !!pick.unavailable}
                        onClick={() => {
                          setPicked(pick);
                          setAccess("read");
                        }}
                      >
                        <PickMark pick={pick} />
                        <span className="min-w-0 flex-1 truncate">
                          <PickName pick={pick} />
                        </span>
                        {!pick.channel && pick.unavailable && (
                          <span className="shrink-0 text-xs">{pick.unavailable}</span>
                        )}
                      </button>
                    ))}
                  </div>
                ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export interface ChatAccessSurface {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * What takes focus when the sheet closes. The row that opened it is gone with its menu by then,
   * and a sheet with nothing to go back to gives focus to the sidebar.
   */
  returnFocus?: () => HTMLElement | null;
}

export function ChatVisibility({
  sessionId,
  machine,
  sharedOnly = false,
  surface,
  parts,
}: {
  sessionId: string;
  machine?: string | undefined;
  sharedOnly?: boolean;
  /** Something else opens it (a menu's row, see `useChatAccessRow`), so it has no button. */
  surface?: ChatAccessSurface | undefined;
  /**
   * Where the two stand apart (a closed Duo held upright): "marks" is only what the chat shows of
   * itself (where it was forked from), "sheet" only Chat access, opened from somewhere else.
   */
  parts?: "marks" | "sheet" | undefined;
}) {
  const { sharing, machineId, shared, chat, canShare, first } = useChatAccess(sessionId, machine);
  const [own, setOwn] = useState(false);
  const open = surface ? surface.open : own;
  const setOpen = surface ? surface.onOpenChange : setOwn;
  const phone = useContext(CompactLayoutContext);
  const { busy, error, run } = useShareAction();
  if (!machineId) return null;
  if (!shared)
    return surface || parts ? null : (
      <span className="text-xs text-fg-secondary">
        {shared === null ? "Sharing unavailable" : "Checking sharing…"}
      </span>
    );
  if (sharedOnly && !shared.length) return null;
  const source = !sharedOnly && sharing?.source?.(machineId, sessionId);
  const visible = audienceSummary(shared);
  // A chat a bot started is its owner's: the list says so before anyone else is given it.
  const started = !!chat?.startedBy;
  return (
    <>
      {parts !== "sheet" && sharing && source && !source.revoked && (
        <Button
          size="sm"
          variant="ghost"
          // A phone's header has room for the mark only: a long title pushed what follows off it.
          className={phone ? "shrink-0" : "max-w-[26%] min-w-0"}
          aria-label={"Forked from " + source.title}
          onClick={() => sharing.select(source.id)}
        >
          <GitFork />
          {!phone && <span className="truncate">Forked from {source.title}</span>}
        </Button>
      )}
      {parts !== "marks" && (first || canShare) && (
        <AccessSurface
          open={open}
          onOpenChange={setOpen}
          returnFocus={surface?.returnFocus}
          trigger={
            surface ? null : (
              // A phone's header has no room for who it is shared with, which shrank to one letter
              // there: it says that the chat is shared, and the sheet says with whom.
              <Button
                size={phone && !first ? "icon-sm" : "sm"}
                variant="ghost"
                className={phone ? "shrink-0" : "max-w-[40%] min-w-0"}
                title={visible}
                aria-label={visible}
              >
                {first ? <Eye /> : <Lock />}
                {phone ? (
                  // Beside a bot's status the eye alone says it is shared: the tab keeps its name.
                  first && <span className="[[data-bot-work]~button>&]:hidden">Shared</span>
                ) : (
                  <span className="truncate">{visible}</span>
                )}
              </Button>
            )
          }
        >
          <div className={fieldStack}>
            {sharing && chat && canShare && (
              <ShareForm
                sharing={sharing}
                chat={chat}
                taken={shared}
                close={() => setOpen(false)}
              />
            )}
            {(first || started) && (
              <div role="group" aria-label="Who has access">
                <p className="pb-ds-1 text-xs text-fg-secondary">Who has access</p>
                <div className="flex min-h-(--ds-size-menu-item) items-center justify-between gap-ds-2">
                  <span className="truncate">You</span>
                  <span className="shrink-0 text-xs text-fg-secondary">Owner</span>
                </div>
                {shared.map((s) => (
                  <div
                    key={s.id}
                    className="flex min-h-(--ds-size-menu-item) items-center gap-ds-2 py-ds-1"
                  >
                    {s.recipient && <PickMark pick={s.recipient} />}
                    <span className="min-w-0 flex-1 truncate">{s.label}</span>
                    {s.setAccess ? (
                      <AccessSelect
                        stop
                        label={"Access for " + s.label}
                        value={s.access}
                        disabled={busy}
                        onChange={(next) =>
                          void run(async () => {
                            if (next === "stop") await s.stop?.();
                            else if (next !== s.access) await s.setAccess?.(next);
                          })
                        }
                      />
                    ) : (
                      s.stop && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() => void run(async () => s.stop?.())}
                        >
                          Stop sharing
                        </Button>
                      )
                    )}
                  </div>
                ))}
                {first && (
                  <p className="pt-ds-2 text-xs text-fg-secondary">
                    Stopping access leaves the message and any private forks in place.
                  </p>
                )}
                {error}
              </div>
            )}
          </div>
        </AccessSurface>
      )}
    </>
  );
}

/** A popover under its button, and a bottom sheet on a phone, where a popover has no room. */
function AccessSurface({
  open,
  onOpenChange,
  returnFocus,
  trigger,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus?: (() => HTMLElement | null) | undefined;
  trigger: ReactNode;
  children: ReactNode;
}) {
  const phone = useContext(CompactLayoutContext);
  const button = useRef<HTMLButtonElement>(null);
  if (phone)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        {trigger && (
          <DialogTrigger asChild ref={button}>
            {trigger}
          </DialogTrigger>
        )}
        <DialogContent
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            // Its own button while that is still there; a tap does not always leave focus on it
            // for the sheet to find, and a sheet with nothing to go back to picks the sidebar.
            const back = returnFocus ? returnFocus() : button.current;
            if (!returnFocus && !back?.isConnected) return;
            event.preventDefault();
            back?.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle>Chat access</DialogTitle>
          </DialogHeader>
          {children}
        </DialogContent>
      </Dialog>
    );
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" aria-label="Chat access" className={pickerClass}>
        {children}
      </PopoverContent>
    </Popover>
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
