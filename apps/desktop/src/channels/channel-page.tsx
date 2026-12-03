import {
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AtSign,
  ChevronDown,
  FolderOpen,
  Hash,
  Lock,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  MessagesSquare,
  Plus,
  UserPlus,
} from "lucide-react";
import type { Channel, ChannelFiles, DmMessage } from "@concors/api-client";
import type { SessionChangeFile, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { MemberAvatar } from "@/direct-messages/avatars";
import { ChatPanel, PanelHeader, PanelShell } from "@/direct-messages/chat-panel";
import { cardKey, panelCovers } from "@/direct-messages/chat-panel-state";
import { MessageComposer } from "@/direct-messages/conversation";
import { membersSummary } from "@/direct-messages/model";
import type { OpenDmCard } from "@/direct-messages/open-card";
import { useChannel, useChannels, useChannelSnapshot } from "./use-channels";
import { InviteDialog } from "./dialogs";
import { FilesTab } from "./files-tab";
import { ChannelMessage, DayLine, NewLine, type RowActions } from "./message";
import {
  byDay,
  dayLabel,
  grouped,
  membersById,
  newLineAt,
  repliesLabel,
  shortTitle,
} from "./model";
import { bringOptions, defaultBring, madeByChats, startChat } from "./start-chat";
import { StartChatDialog, type StartChoice } from "./start-chat-dialog";
import { useStartPlaces } from "./use-start-places";

/*
 * A channel's page (docs/channels.md): its messages, Files & links, and More; the thread or chat
 * opened from it in the one panel on the right, with a back arrow between the two; and Start a
 * chat, whose chat opens beside the channel and whose live card goes into the thread.
 */

type PanelEntry = { kind: "thread"; id: string } | { kind: "chat"; card: OpenDmCard };

/** "# launch  Everything for the Dec 8 launch", for the page's header row. */
export function ChannelTitle({ id }: { id: string | null }) {
  const channel = useChannel(id);
  const Icon = channel?.private ? Lock : Hash;
  return (
    <h1 className="flex min-w-0 items-baseline gap-2 border border-transparent px-2 py-0.5 text-ui">
      <span className="flex shrink-0 items-center gap-1 self-center">
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
        <span>{channel?.name ?? "Channel"}</span>
      </span>
      {channel?.topic && (
        <span className="min-w-0 truncate text-xs text-muted-foreground">{channel.topic}</span>
      )}
    </h1>
  );
}

/** Members' faces and how many, and Invite, at the end of the header row. */
export function ChannelHeaderActions({
  id,
  compact = false,
}: {
  id: string | null;
  compact?: boolean;
}) {
  const channel = useChannel(id);
  const [inviting, setInviting] = useState(false);
  if (!channel) return null;
  return (
    <>
      {!compact && (
        <>
          <ul aria-label="Members" className="flex shrink-0 items-center -space-x-1">
            {channel.members.slice(0, 4).map((member) => (
              <li key={member.id}>
                <SidebarTooltip
                  place="title-bar"
                  content={
                    member.kind === "bot"
                      ? `${member.name}, bot of ${member.ownerName ?? "a teammate"}`
                      : member.name
                  }
                >
                  <span className="inline-flex">
                    <MemberAvatar member={member} className="ring-2 ring-background" />
                  </span>
                </SidebarTooltip>
              </li>
            ))}
          </ul>
          <span className="shrink-0 text-xs text-muted-foreground">
            {membersSummary(channel.members)}
          </span>
        </>
      )}
      {channel.joined &&
        (compact ? (
          <Button variant="ghost" size="icon" aria-label="Invite" onClick={() => setInviting(true)}>
            <UserPlus className="size-4" />
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => setInviting(true)}>
            <UserPlus aria-hidden="true" />
            Invite
          </Button>
        ))}
      {inviting && <InviteDialog channel={channel} onClose={() => setInviting(false)} />}
    </>
  );
}

export function ChannelView({
  channelId,
  machineName,
  selectedMachineId,
  organizationId,
  me,
  here,
  onOpenInWorkspace,
  compact = false,
}: {
  channelId: string;
  /** The machine this window is connected to, where chats from the channel start. */
  machineName: string;
  selectedMachineId: string;
  organizationId: string | undefined;
  me: { name: string };
  here: { workspace: WorkspaceSnapshot | null; canEdit: boolean };
  onOpenInWorkspace: (card: OpenDmCard) => void;
  /** On a phone: tabs without icons, tighter sides. */
  compact?: boolean;
}) {
  const context = useChannels();
  const snapshot = useChannelSnapshot();
  const channel = useChannel(channelId);
  const connection = useContext(TerminalConnectionContext);
  const places = useStartPlaces();
  const store = context?.store;
  const [tab, setTab] = useState<"messages" | "files">("messages");
  const [panel, setPanel] = useState<PanelEntry[]>([]);
  const [starting, setStarting] = useState<{ threadId: string | null } | null>(null);
  const [startFiles, setStartFiles] = useState<ChannelFiles | null>(null);
  const [startChanges, setStartChanges] = useState<{ card: OpenDmCard; file: SessionChangeFile }[]>(
    [],
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [mentionKey, setMentionKey] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => store?.open(channelId), [store, channelId]);
  // Where the reader stopped, kept while the channel is on screen: the red New line stays put
  // as the channel is marked read, until they post.
  const [newFrom, setNewFrom] = useState<number | null | undefined>(undefined);
  if (newFrom === undefined && channel) setNewFrom(channel.joined ? channel.lastReadSeq : null);
  const log = snapshot.logs.get(channelId);
  const messages = useMemo(() => log?.messages ?? [], [log?.messages]);
  const last = messages.at(-1);
  useEffect(() => {
    if (!store || !last || !channel?.joined || document.visibilityState !== "visible") return;
    void store.markRead(channelId, last.seq);
  }, [store, channelId, last, channel?.joined, channel?.unread, channel?.mentions]);
  const top = panel.at(-1) ?? null;
  const push = (entry: PanelEntry) =>
    setPanel((current) => {
      const key = (e: PanelEntry) => (e.kind === "thread" ? `t:${e.id}` : `c:${cardKey(e.card)}`);
      const was = current.at(-1);
      if (was && key(was) === key(entry)) return current.slice(0, -1);
      return [...current.filter((e) => key(e) !== key(entry)), entry].slice(-2);
    });
  if (!context || !store) return null;
  if (!channel)
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {snapshot.loaded && !log?.loading
          ? "This channel is gone, or you cannot see it."
          : "Loading…"}
      </div>
    );
  const canStart = channel.joined && !!context.machineId && !!connection && places.length > 0;
  const openedCard = top?.kind === "chat" ? cardKey(top.card) : null;
  const actions: RowActions = {
    me: context.me,
    joined: channel.joined,
    canStart,
    openedCard,
    onOpenCard: (card) => push({ kind: "chat", card }),
    onReact: (message, emoji) => void store.react(channel.id, message, emoji),
    onOpenThread: (message) => push({ kind: "thread", id: message.id }),
    onStartChat: (threadId) => openStart(threadId),
  };
  const openStart = (threadId: string | null) => {
    setStartFiles(null);
    setStarting({ threadId });
    void api
      .channelFiles(channel.id)
      .catch((): ChannelFiles => ({ links: [], chats: [] }))
      .then(async (files) => {
        // The files chats here changed on this machine can come along too.
        const made = await madeByChats(connection, context.machineId, files.chats);
        setStartChanges(made.flatMap((item) => (item.kind === "file" ? [item] : [])));
        setStartFiles(files);
      });
  };
  const threadOf = (threadId: string | null): DmMessage[] | null => {
    if (!threadId) return null;
    const thread = snapshot.threads.get(threadId);
    const parent = thread?.parent ?? messages.find((m) => m.id === threadId);
    return parent ? [parent, ...(thread?.replies ?? [])] : null;
  };
  const begin = async (choice: StartChoice) => {
    const machineId = context.machineId;
    if (!connection || !machineId || !starting) return;
    const threadId = starting.threadId;
    const chat = await startChat(connection, {
      projectId: choice.projectId,
      provider: choice.provider,
      text: choice.text,
      bring: choice.bring,
      name: shortTitle(choice.text, 4),
    });
    let problem: string | null = null;
    if (choice.role !== "none")
      try {
        await api.share(machineId, {
          organizationId: context.team.id,
          resource: { kind: "session", projectId: choice.projectId, sessionId: chat.sessionId },
          grantee: { kind: "channel", conversationId: channel.id },
          role: choice.role,
          workspaceName: choice.workspaceName,
          sessionName: chat.name,
        });
      } catch (cause) {
        problem = cause instanceof Error ? cause.message : "Sharing failed";
      }
    const posted = await store.send(channel.id, {
      body: `Started a chat in ${choice.workspaceName}.`,
      cards: [
        {
          machineId,
          projectId: choice.projectId,
          sessionId: chat.sessionId,
          name: chat.name,
          status: "working",
          filesChanged: 0,
        },
      ],
      ...(threadId ? { threadId } : {}),
    });
    setStarting(null);
    setNotice(
      problem ? `The chat started, but it is not shared with #${channel.name}: ${problem}` : null,
    );
    const card = posted.cards[0];
    // Started from a thread, the chat replaces it in the panel; Back returns to the thread.
    if (card?.access === "open")
      setPanel(
        threadId
          ? [
              { kind: "thread", id: threadId },
              { kind: "chat", card },
            ]
          : [{ kind: "chat", card }],
      );
  };

  const covers = !!top && panelCovers(width);
  const pad = compact ? "12px" : "20px";
  const startThread = starting ? threadOf(starting.threadId) : null;
  const options = starting
    ? bringOptions({ channel, thread: startThread, files: startFiles, changes: startChanges })
    : [];
  const panelMessages = [...messages, ...[...snapshot.threads.values()].flatMap((t) => t.replies)];
  return (
    <div ref={root} className="relative flex h-full min-h-0 min-w-0">
      <div
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
        inert={covers || undefined}
        aria-hidden={covers || undefined}
      >
        <Tabs channel={channel} tab={tab} compact={compact} onTab={setTab} />
        {notice && (
          <p
            role="alert"
            className="mx-3 mb-1 rounded-md bg-destructive/5 px-3 py-1.5 text-xs text-destructive"
          >
            {notice}
          </p>
        )}
        <div className="min-h-0 min-w-0 flex-1">
          {tab === "files" ? (
            <FilesTab
              channel={channel}
              machineId={context.machineId}
              compact={compact}
              onOpenChat={(card) => push({ kind: "chat", card })}
            />
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              <MessageList
                channel={channel}
                messages={messages}
                hasMore={!!log?.hasMore}
                loading={!!log?.loading}
                onOlder={() => void store.loadOlder(channelId)}
                newFrom={newFrom ?? null}
                meId={context.me.id}
                pad={pad}
                actions={actions}
              />
              {channel.joined ? (
                <MessageComposer
                  label={`Message #${channel.name}`}
                  members={channel.members}
                  wide
                  frame={compact ? "shrink-0 px-3 pb-3" : "shrink-0 px-5 pb-4"}
                  focusKey={mentionKey}
                  onSend={async (input) => {
                    await store.send(channel.id, input);
                    setNewFrom(null);
                  }}
                  leading={
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label="Add"
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted"
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" side="top" className="w-max">
                        {canStart && (
                          <DropdownMenuItem onSelect={() => openStart(null)}>
                            <MessageSquarePlus aria-hidden="true" />
                            Start a chat
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onSelect={() => setMentionKey((k) => k + 1)}>
                          <AtSign aria-hidden="true" />
                          Tag people, bots and chats
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  }
                />
              ) : (
                <JoinBar channel={channel} compact={compact} />
              )}
            </div>
          )}
        </div>
      </div>
      {top?.kind === "thread" && (
        <ThreadPanel
          key={top.id}
          channel={channel}
          threadId={top.id}
          covers={covers}
          actions={actions}
          canStart={canStart}
          onBack={panel.length > 1 ? () => setPanel((p) => p.slice(0, -1)) : undefined}
          onClose={() => setPanel([])}
          onStart={() => openStart(top.id)}
        />
      )}
      {top?.kind === "chat" && (
        <ChatPanel
          key={cardKey(top.card)}
          conversationId={channel.id}
          card={top.card}
          covers={covers}
          selectedMachineId={selectedMachineId}
          organizationId={organizationId}
          me={me}
          here={here}
          messages={panelMessages}
          besideClassName="w-[min(420px,45%)]"
          onBack={panel.length > 1 ? () => setPanel((p) => p.slice(0, -1)) : undefined}
          onClose={() => setPanel([])}
          onOpenInWorkspace={(card) => {
            setPanel([]);
            onOpenInWorkspace(card);
          }}
        />
      )}
      {starting && (
        <StartChatDialog
          key={startFiles ? "ready" : "loading"}
          channel={channel}
          fromThread={!!starting.threadId}
          machineName={machineName}
          options={options}
          initial={defaultBring(options, startThread)}
          onStart={begin}
          onClose={() => setStarting(null)}
        />
      )}
    </div>
  );
}

/** Messages, Files & links, and More: the bot pane's tab strip. */
function Tabs({
  channel,
  tab,
  compact,
  onTab,
}: {
  channel: Channel;
  tab: "messages" | "files";
  compact: boolean;
  onTab: (tab: "messages" | "files") => void;
}) {
  const context = useChannels();
  const [inviting, setInviting] = useState(false);
  const item = (key: "messages" | "files", Icon: typeof MessageCircle, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === key}
      onClick={() => onTab(key)}
      className={cn(
        "mobile-hit-area flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-ui whitespace-nowrap",
        tab === key
          ? "bg-background text-foreground shadow-xs"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {!compact && <Icon className="size-3.5" aria-hidden="true" />}
      {label}
    </button>
  );
  return (
    <div className="flex shrink-0 items-center px-3 pt-2 pb-1">
      <div
        role="tablist"
        aria-label="Channel"
        className="tab-strip inline-flex max-w-full overflow-x-auto rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
      >
        {item("messages", MessageCircle, "Messages")}
        {item("files", FolderOpen, "Files & links")}
        {channel.joined && context && (
          <DropdownMenu>
            <DropdownMenuTrigger className="mobile-hit-area flex h-7 shrink-0 items-center gap-1 rounded-md px-2.5 text-ui whitespace-nowrap text-muted-foreground hover:text-foreground aria-expanded:text-foreground">
              More
              <ChevronDown className="size-3.5" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel>Alerts</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={channel.alerts}
                onValueChange={(value) =>
                  void context.store
                    .setAlerts(channel.id, value as Channel["alerts"])
                    .catch(() => undefined)
                }
              >
                <DropdownMenuRadioItem value="mentions">
                  @mentions and your threads
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="all">Every message</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="off">Off</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setInviting(true)}>
                <UserPlus aria-hidden="true" />
                Invite people
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive"
                onSelect={() => void context.store.leave(channel.id).catch(() => undefined)}
              >
                <LogOut aria-hidden="true" />
                Leave channel
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {inviting && <InviteDialog channel={channel} onClose={() => setInviting(false)} />}
    </div>
  );
}

function MessageList({
  channel,
  messages,
  hasMore,
  loading,
  onOlder,
  newFrom,
  meId,
  pad,
  actions,
}: {
  channel: Channel;
  messages: readonly DmMessage[];
  hasMore: boolean;
  loading: boolean;
  onOlder: () => void;
  newFrom: number | null;
  meId: string;
  pad: string;
  actions: RowActions;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const last = messages.at(-1);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [messages.length, last?.seq, last?.tags.length, last?.reactions.length]);
  const members = membersById(channel);
  const line = newLineAt(messages, newFrom, meId);
  return (
    <div
      ref={scroller}
      role="log"
      aria-label={`#${channel.name}`}
      onScroll={(event) => {
        const element = event.currentTarget;
        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
      }}
      className="chat-scroll min-h-0 flex-1 overflow-y-auto"
    >
      <div
        className="flex w-full flex-col"
        style={{ ["--ch-pad" as string]: pad, padding: `8px ${pad} 12px` }}
      >
        {hasMore && (
          <Button
            type="button"
            variant="ghost"
            className="self-center"
            disabled={loading}
            onClick={onOlder}
          >
            Show earlier messages
          </Button>
        )}
        {loading && !messages.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">Loading messages…</p>
        )}
        {!loading && !messages.length && (
          <p className="py-6 text-center text-sm text-muted-foreground">
            This is the start of #{channel.name}. Say hello, or tag a bot with @.
          </p>
        )}
        {byDay(messages).map((day) => (
          <section key={day.day} className="relative">
            <DayLine label={dayLabel(day.day)} />
            {day.messages.map((message, index) => (
              <Fragment key={message.id}>
                {message.seq === line && <NewLine />}
                <ChannelMessage
                  message={message}
                  members={members}
                  grouped={message.seq !== line && grouped(day.messages[index - 1], message)}
                  actions={actions}
                />
              </Fragment>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

/** Reading a public channel without being in it: a way in, in the composer's place. */
function JoinBar({ channel, compact }: { channel: Channel; compact: boolean }) {
  const context = useChannels();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!context) return null;
  return (
    <div className={compact ? "shrink-0 px-3 pb-3" : "shrink-0 px-5 pb-4"}>
      <div className="flex w-full flex-wrap items-center gap-3 rounded-2xl border bg-muted/50 px-4 py-3 text-sm">
        <span className="min-w-0 flex-1">
          {error ?? `You are reading #${channel.name}. Join to post and to get alerts.`}
        </span>
        <Button
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            void context.store
              .join(channel.id)
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : "Could not join"),
              )
              .finally(() => setBusy(false));
          }}
        >
          Join channel
        </Button>
      </div>
    </div>
  );
}

function ThreadPanel({
  channel,
  threadId,
  covers,
  actions,
  canStart,
  onBack,
  onClose,
  onStart,
}: {
  channel: Channel;
  threadId: string;
  covers: boolean;
  actions: RowActions;
  canStart: boolean;
  onBack: (() => void) | undefined;
  onClose: () => void;
  onStart: () => void;
}) {
  const context = useChannels();
  const snapshot = useChannelSnapshot();
  const store = context?.store;
  useEffect(() => store?.openThread(channel.id, threadId), [store, channel.id, threadId]);
  const thread = snapshot.threads.get(threadId);
  const parent =
    thread?.parent ?? snapshot.logs.get(channel.id)?.messages.find((m) => m.id === threadId);
  const replies = thread?.replies ?? [];
  const scroller = useRef<HTMLDivElement>(null);
  const last = replies.at(-1);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [replies.length, last?.tags.length]);
  if (!store) return null;
  const members = membersById(channel);
  const count = parent?.replyCount ?? replies.length;
  const body: ReactNode = !parent ? (
    <p className="p-6 text-center text-sm text-muted-foreground">
      {thread?.error ?? "Loading the thread…"}
    </p>
  ) : (
    <>
      <div ref={scroller} className="chat-scroll min-h-0 flex-1 overflow-y-auto">
        <div
          className="flex flex-col"
          style={{ ["--ch-pad" as string]: "16px", padding: "4px 16px 12px" }}
        >
          <ChannelMessage
            message={parent}
            members={members}
            grouped={false}
            inThread
            actions={actions}
          />
          <div className="flex items-center gap-3 py-1 text-xs text-muted-foreground">
            <span className="shrink-0">{count ? repliesLabel(count) : "No replies yet"}</span>
            <span className="h-px flex-1 bg-border" />
          </div>
          {replies.map((reply, index) => (
            <ChannelMessage
              key={reply.id}
              message={reply}
              members={members}
              grouped={grouped(replies[index - 1], reply)}
              inThread
              actions={actions}
            />
          ))}
        </div>
      </div>
      {channel.joined && (
        <MessageComposer
          label="Reply in thread"
          placeholder="Reply…"
          members={channel.members}
          wide
          tagButton={false}
          frame="shrink-0 px-3 pb-3"
          onSend={(input) => store.send(channel.id, { ...input, threadId })}
          leading={
            canStart ? (
              <button
                type="button"
                onClick={onStart}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                Start a chat from this thread
              </button>
            ) : undefined
          }
        />
      )}
    </>
  );
  return (
    <PanelShell label="Thread" covers={covers} besideClassName="w-[min(420px,45%)]">
      <PanelHeader
        title="Thread"
        badge={
          <span data-thread-channel className="min-w-0 truncate text-sm text-muted-foreground">
            #{channel.name}
          </span>
        }
        icon={
          <MessagesSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        }
        closeLabel="Close thread"
        onBack={onBack}
        onClose={onClose}
      />
      <div data-ch-thread={threadId} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {body}
      </div>
    </PanelShell>
  );
}
