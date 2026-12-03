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
import { Popover } from "radix-ui";
import { ArrowUp, AtSign, LoaderCircle, MessageSquare, MoreHorizontal, X } from "lucide-react";
import type { DmCardInput, DmConversation, DmMember, DmMessage } from "@concors/api-client";
import { dmCardStage, dmCardStatus, type AgentInfo } from "@concors/protocol";
import { AgentMarkdown } from "@/agents/markdown";
import { AgentLoadingIcon } from "@/agents/activity";
import { useAgents } from "@/agents/context";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { MemberAvatar } from "./avatars";
import { BotLabel } from "@/bots/bot-label";
import { isMachineOwner, useTeamAccess } from "@/team/access";
import { memberRoleOnMachine } from "@/team/member-chats";
import { MemberMenu } from "@/team/member-panel";
import { RemoteChatsContext, useSharedWithMe } from "@/team/remote-connection";
import { splitWatchLinks } from "@/team/open-watch-link";
import { WatchLinkAnchor } from "@/team/watch-link-anchor";
import { knownWorkspace } from "@/files/context";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useDirectMessages, useDmSnapshot } from "./use-direct-messages";
import { withMentions } from "./mentions";
import {
  keptMentions,
  matchNames,
  membersSummary,
  mentionQuery,
  ownChats,
  tagStatusLabel,
} from "./model";
import { SessionCard } from "./session-card";
import { cardKey } from "./chat-panel-state";

/*
 * One conversation: its messages, with who wrote each (people round, bots square), session cards
 * kept live, and a composer whose @ names people, the conversation's bots (which tags them) and
 * the chats of the machine this window is connected to (which posts them as cards).
 */

/** The conversation's name and members, for the page's header row. */
export function ConversationHeader({
  conversation,
  compact = false,
}: {
  conversation: DmConversation | undefined;
  /** On a phone: the options alone. */
  compact?: boolean;
}) {
  const context = useDirectMessages();
  const access = useTeamAccess();
  const connection = useContext(TerminalConnectionContext);
  const remote = useContext(RemoteChatsContext);
  // Their own machines shared with this person: the panel lists their chats there too.
  const shared = useSharedWithMe(!!remote && !compact).data;
  if (!conversation || !context) return null;
  const projects = knownWorkspace(connection)?.projects ?? [];
  return (
    <>
      {!compact && (
        <>
          <ul aria-label="Members" className="flex shrink-0 items-center -space-x-1">
            {conversation.members.slice(0, 5).map((member) => (
              <li key={member.id}>
                {member.kind === "person" && member.userId !== context.me.id ? (
                  <MemberMenu
                    person={{
                      id: member.userId,
                      name: member.name,
                      ...(access?.machineOwner?.id === member.userId ? { owner: true } : {}),
                    }}
                    role={memberRoleOnMachine(access, projects, member.userId)}
                    here={!!access?.present.some((person) => person.id === member.userId)}
                    // Not the machine in view: its chats are listed already, once.
                    shared={shared?.find(
                      (entry) =>
                        entry.owner.userId === member.userId &&
                        entry.machine.id !== context.machineId,
                    )}
                    tooltip={memberLabel(member)}
                  >
                    <button
                      type="button"
                      aria-label={memberLabel(member)}
                      data-member={member.userId}
                      className="inline-flex rounded-full focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <MemberAvatar member={member} className="ring-2 ring-background" />
                    </button>
                  </MemberMenu>
                ) : (
                  <SidebarTooltip place="title-bar" content={memberLabel(member)}>
                    <span aria-label={memberLabel(member)} className="inline-flex">
                      <MemberAvatar member={member} className="ring-2 ring-background" />
                    </span>
                  </SidebarTooltip>
                )}
              </li>
            ))}
          </ul>
          <span className="shrink-0 text-xs text-muted-foreground">
            {membersSummary(conversation.members)}
          </span>
        </>
      )}
      <DropdownMenu>
        <SidebarTooltip place="title-bar" content="Conversation options">
          <DropdownMenuTrigger
            aria-label="Conversation options"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
        </SidebarTooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => void context.store.leave(conversation.id)}
            className="text-destructive"
          >
            {conversation.members.some((m) => m.kind === "bot" && m.userId === context.me.id)
              ? "Leave, with your bots"
              : "Leave conversation"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function memberLabel(member: DmMember): string {
  return member.kind === "bot"
    ? `${member.name}, bot of ${member.ownerName ?? "a teammate"}`
    : member.name;
}

export function ConversationPage({ conversationId }: { conversationId: string }) {
  const context = useDirectMessages();
  const snapshot = useDmSnapshot();
  const conversation = snapshot.conversations.find((c) => c.id === conversationId);
  const thread = snapshot.threads.get(conversationId);
  const log = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const store = context?.store;
  useEffect(() => store?.open(conversationId), [store, conversationId]);
  const messages = thread?.messages ?? [];
  const last = messages.at(-1);
  // Read once it is on screen, while the window is in front.
  useEffect(() => {
    if (!store || !last || document.visibilityState !== "visible") return;
    void store.markRead(conversationId, last.seq);
  }, [store, conversationId, last, conversation?.unread]);
  // New messages keep the view at the bottom, unless someone scrolled up to read.
  useLayoutEffect(() => {
    const element = log.current;
    if (element && pinned.current) element.scrollTop = element.scrollHeight;
  }, [messages.length, last?.seq, last?.tags.length]);
  if (!context) return null;
  if (!conversation)
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        {snapshot.loaded ? "This conversation is gone, or you left it." : "Loading…"}
      </div>
    );
  const members = new Map(conversation.members.map((m) => [m.id, m]));
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={log}
        role="log"
        aria-label="Conversation"
        onScroll={(event) => {
          const element = event.currentTarget;
          pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
        }}
        className="chat-scroll min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
          {thread?.hasMore && (
            <Button
              type="button"
              variant="ghost"
              className="self-center"
              disabled={thread.loading}
              onClick={() => void store?.loadOlder(conversationId)}
            >
              Show earlier messages
            </Button>
          )}
          {thread?.loading && !messages.length && (
            <p className="text-center text-sm text-muted-foreground">Loading messages…</p>
          )}
          {thread && !thread.loading && !messages.length && (
            <p className="text-center text-sm text-muted-foreground">
              Say hello. Type @ to name someone, tag a bot, or share one of your chats.
            </p>
          )}
          {messages.map((message) => (
            <Message
              key={message.id}
              message={message}
              mine={message.author.kind === "person" && message.author.userId === context.me.id}
              members={members}
            />
          ))}
        </div>
      </div>
      <Composer conversation={conversation} />
    </div>
  );
}

function when(at: string): string {
  const date = new Date(at);
  const today = new Date().toDateString() === date.toDateString();
  return today
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

/**
 * A person's message: their words as typed, with mentions marked and watch links made links, so
 * a teammate opens the chat from the message (docs/watch-links.md). Other addresses stay text.
 */
function messageBody(body: string, names: readonly string[]): ReactNode[] {
  return splitWatchLinks(body, window.location.origin).map((part, index) =>
    part.kind === "watch" ? (
      <WatchLinkAnchor key={index} id={part.id} href={part.url}>
        {part.url}
      </WatchLinkAnchor>
    ) : (
      <Fragment key={index}>{withMentions(part.text, names)}</Fragment>
    ),
  );
}

function Message({
  message,
  mine,
  members,
}: {
  message: DmMessage;
  mine: boolean;
  members: ReadonlyMap<string, DmMember>;
}) {
  const context = useDirectMessages();
  const names = [...members.values()].map((m) => m.name);
  if (message.author.kind === "system")
    return (
      <p data-dm-message="system" className="text-center text-xs text-muted-foreground">
        {message.body}
      </p>
    );
  const pending = message.tags.flatMap((tag) => {
    const label = tagStatusLabel(members.get(tag.memberId)?.name ?? "The bot", tag.status);
    return label ? [label] : [];
  });
  const cards = message.cards.length > 0 && (
    <div className="mt-2 flex flex-col gap-2">
      {message.cards.map((card) => (
        <SessionCard
          key={card.id}
          card={card}
          open={card.access === "open" && context?.openedCard === cardKey(card)}
          onOpen={(open) => context?.onOpenCard(open)}
        />
      ))}
    </div>
  );
  const answering = pending.map((label) => (
    <p
      key={label}
      role="status"
      className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"
    >
      <AgentLoadingIcon className="size-3.5" />
      {label}
    </p>
  ));
  if (mine)
    return (
      <article data-dm-message="mine" className="ml-auto flex max-w-[90%] flex-col items-end">
        {message.body && (
          <div className="mobile-user-bubble rounded-2xl bg-raised-fill px-4 py-3">
            <div className="chat-markdown break-words">
              <p className="whitespace-pre-wrap">{messageBody(message.body, names)}</p>
            </div>
          </div>
        )}
        {cards}
        {answering}
      </article>
    );
  const author = message.author;
  return (
    <article data-dm-message={author.kind} className="flex gap-3">
      {author.kind === "bot" ? (
        <MemberAvatar
          member={{
            kind: "bot",
            name: author.name,
            color: author.color,
            botId: author.memberId ? members.get(author.memberId)?.botId : undefined,
          }}
          size={26}
          live
          className="mt-1 w-8 justify-center"
        />
      ) : (
        <MemberAvatar
          member={{ kind: author.kind, name: author.name, color: null }}
          size={24}
          className="mt-0.5"
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">{author.name}</span>
          {author.kind === "bot" && <BotLabel />}
          <time className="text-xs text-muted-foreground" dateTime={message.createdAt}>
            {when(message.createdAt)}
          </time>
        </p>
        {author.kind === "bot" ? (
          <AgentMarkdown>{message.body}</AgentMarkdown>
        ) : (
          message.body && (
            <div className="chat-markdown break-words">
              <p className="whitespace-pre-wrap">{messageBody(message.body, names)}</p>
            </div>
          )
        )}
        {cards}
        {answering}
      </div>
    </article>
  );
}

type Choice =
  | { kind: "person"; id: string; name: string; member: DmMember }
  | { kind: "bot"; id: string; name: string; member: DmMember }
  | { kind: "chat"; id: string; name: string; agent: AgentInfo };

function Composer({ conversation }: { conversation: DmConversation }) {
  const context = useDirectMessages();
  if (!context) return null;
  return (
    <MessageComposer
      label={`Message ${conversation.name}`}
      members={conversation.members}
      onSend={(input) => context.store.send(conversation.id, input)}
    />
  );
}

/**
 * The composer of direct messages and channels: its @ names people, the conversation's bots (which
 * tags them) and the chats of the machine this window is connected to (which posts them as cards).
 */
export function MessageComposer({
  label,
  placeholder = label,
  members,
  onSend,
  leading,
  tagButton = true,
  frame = "shrink-0 px-4 pb-4",
  wide = false,
  focusKey,
}: {
  label: string;
  placeholder?: string;
  members: readonly DmMember[];
  onSend: (input: { body: string; mentions: string[]; cards?: DmCardInput[] }) => Promise<unknown>;
  /** Before the @ button: a channel's "+" menu, a thread's Start a chat. */
  leading?: ReactNode;
  /** The "People, bots and chats" button; typing @ works without it. */
  tagButton?: boolean;
  /** Classes of the space around the box. */
  frame?: string;
  /** Full width, as a channel's rows are; a conversation keeps its reading width. */
  wide?: boolean;
  /** Changing it puts the caret in the box (an @ asked for from outside, for one). */
  focusKey?: number;
}) {
  const context = useDirectMessages();
  const access = useTeamAccess();
  const agents = useAgents();
  const [draft, setDraft] = useState("");
  const [caret, setCaret] = useState(0);
  const [mentions, setMentions] = useState<Extract<Choice, { kind: "person" | "bot" }>[]>([]);
  const [cards, setCards] = useState<AgentInfo[]>([]);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const position = pendingCaret.current;
    if (position === null) return;
    pendingCaret.current = null;
    field.current?.focus();
    field.current?.setSelectionRange(position, position);
  });
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  }, [draft]);
  const query = mentionQuery(draft, caret);
  const open = !!query && dismissed !== query.start;
  const meId = context?.me.id;
  // Your chats on this cloud machine, newest first: what you can post as a live card.
  const ownsMachine = isMachineOwner(access);
  const chats = useMemo(
    () =>
      context?.machineId
        ? ownChats(
            agents.filter((a) => !a.supervisor && !a.botId && !a.dmThread),
            meId,
            ownsMachine,
          ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        : [],
    [agents, context?.machineId, meId, ownsMachine],
  );
  const groups = useMemo(() => {
    if (!query) return [];
    const people = members
      .filter((m) => m.kind === "person" && m.userId !== meId)
      .map((member) => ({ kind: "person" as const, id: member.id, name: member.name, member }));
    const bots = members
      .filter((m) => m.kind === "bot")
      .map((member) => ({ kind: "bot" as const, id: member.id, name: member.name, member }));
    const sessions = chats.map((agent) => ({
      kind: "chat" as const,
      id: agent.id,
      name: agent.paneName ?? agent.tabName ?? agent.name,
      agent,
    }));
    return [
      { label: "Your chats", items: matchNames(sessions, query.query, 5) as Choice[] },
      { label: "People", items: matchNames(people, query.query) as Choice[] },
      { label: "Bots", items: matchNames(bots, query.query) as Choice[] },
    ].filter((group) => group.items.length);
  }, [query, members, chats, meId]);
  const flat = groups.flatMap((group) => group.items);
  // An @ at the caret, which opens the list of who and what it can name.
  const startMention = () => {
    const element = field.current;
    const at = element?.selectionStart ?? draft.length;
    const prefix = at > 0 && !/\s$/.test(draft.slice(0, at)) ? " @" : "@";
    setDraft(draft.slice(0, at) + prefix + draft.slice(at));
    setCaret(at + prefix.length);
    setDismissed(null);
    pendingCaret.current = at + prefix.length;
  };
  const mentionFrom = useRef(startMention);
  useEffect(() => {
    mentionFrom.current = startMention;
  });
  useEffect(() => {
    if (focusKey) mentionFrom.current();
  }, [focusKey]);
  if (!context) return null;

  const choose = (pick: Choice) => {
    if (!query) return;
    const before = draft.slice(0, query.start);
    const after = draft.slice(caret);
    if (pick.kind === "chat") {
      // A chat becomes a card under the message, not words in it.
      setCards((current) =>
        current.some((a) => a.id === pick.id) ? current : [...current, pick.agent],
      );
      const next = before + after.replace(/^ /, "");
      setDraft(next);
      setCaret(before.length);
      pendingCaret.current = before.length;
    } else {
      const text = `@${pick.name} `;
      setMentions((current) => [...current, pick]);
      setDraft(before + text + after);
      setCaret(before.length + text.length);
      pendingCaret.current = before.length + text.length;
    }
    setActive(0);
  };

  const send = async () => {
    const body = draft.trim();
    if ((!body && !cards.length) || sending) return;
    setSending(true);
    setError(null);
    const machineId = context.machineId;
    try {
      await onSend({
        body,
        mentions: keptMentions(body, mentions).map((m) => m.id),
        ...(cards.length && machineId
          ? {
              cards: cards.map((agent): DmCardInput => ({
                machineId,
                projectId: agent.projectId,
                sessionId: agent.id,
                name: agent.paneName ?? agent.tabName ?? agent.name,
                status: dmCardStatus(agent),
                filesChanged: agent.changes?.files ?? 0,
                ...(agent.onlyMe ? { onlyMe: true } : {}),
              })),
            }
          : {}),
      });
      setDraft("");
      setMentions([]);
      setCards([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send");
    } finally {
      setSending(false);
      field.current?.focus();
    }
  };

  return (
    <div className={frame}>
      <form
        ref={form}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
        className={`relative w-full rounded-2xl border bg-background p-2 shadow-sm focus-within:border-primary/40 ${wide ? "" : "mx-auto max-w-3xl"}`}
      >
        {cards.length > 0 && (
          <ul aria-label="Chats to share" className="flex flex-wrap gap-1.5 px-2 pt-1 pb-2">
            {cards.map((agent) => (
              <li
                key={agent.id}
                className="flex h-7 max-w-full items-center gap-1.5 rounded-md bg-muted pr-1 pl-2 text-xs"
              >
                <MessageSquare
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate">
                  {agent.paneName ?? agent.tabName ?? agent.name}
                </span>
                <button
                  type="button"
                  aria-label={`Do not share ${agent.paneName ?? agent.tabName ?? agent.name}`}
                  onClick={() => setCards((current) => current.filter((a) => a.id !== agent.id))}
                  className="rounded-sm p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Popover.Root
          open={open && flat.length > 0}
          onOpenChange={(next) => !next && setDismissed(query?.start ?? null)}
        >
          <Popover.Anchor virtualRef={form as React.RefObject<HTMLElement>} />
          <Popover.Portal>
            <Popover.Content
              side="top"
              align="start"
              sideOffset={8}
              collisionPadding={12}
              onOpenAutoFocus={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => event.preventDefault()}
              onInteractOutside={(event) => {
                if (event.target instanceof Node && form.current?.contains(event.target))
                  event.preventDefault();
              }}
              className="z-50 w-(--radix-popover-trigger-width) max-w-[calc(100vw-24px)] text-popover-foreground"
            >
              <div
                role="listbox"
                aria-label="Mention"
                className="chat-scroll flex max-h-80 flex-col overflow-auto rounded-2xl border bg-popover py-1 shadow-lg"
              >
                {groups.map((group) => (
                  <div key={group.label} role="group" aria-label={group.label}>
                    <p className="px-4 pt-2 pb-1 text-xs text-muted-foreground">{group.label}</p>
                    {group.items.map((pick) => {
                      const index = flat.indexOf(pick);
                      return (
                        <button
                          type="button"
                          role="option"
                          key={pick.kind + pick.id}
                          aria-selected={active === index}
                          onMouseMove={() => setActive(index)}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => choose(pick)}
                          className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${active === index ? "bg-accent" : "hover:bg-accent/60"}`}
                        >
                          {pick.kind === "chat" ? (
                            <MessageSquare
                              className="size-4 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                          ) : (
                            <MemberAvatar member={pick.member} size={16} />
                          )}
                          <span className="min-w-0 flex-1 truncate">{pick.name}</span>
                          {pick.kind === "chat" && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {dmCardLabel(pick.agent)}
                            </span>
                          )}
                          {pick.kind === "bot" && pick.member.ownerName && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {pick.member.userId === meId ? "Yours" : pick.member.ownerName}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <textarea
          ref={field}
          aria-label={label}
          placeholder={placeholder}
          value={draft}
          rows={1}
          maxLength={8000}
          onChange={(event) => {
            setDraft(event.target.value);
            setCaret(event.target.selectionStart);
            setActive(0);
            setError(null);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onKeyDown={(event) => {
            if (open && flat.length) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const step = event.key === "ArrowDown" ? 1 : -1;
                setActive((index) => (index + step + flat.length) % flat.length);
                return;
              }
              if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                const pick = flat[active];
                if (pick) choose(pick);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setDismissed(query?.start ?? null);
                return;
              }
            }
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          className="block max-h-[200px] w-full resize-none bg-transparent px-2 py-1.5 text-ui outline-none placeholder:text-muted-foreground"
        />
        <div className={`flex items-center pt-1 ${leading ? "gap-1" : "gap-2"}`}>
          {leading}
          {tagButton && (
            <button
              type="button"
              onClick={startMention}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <AtSign className="size-3.5" aria-hidden="true" />
              {context.machineId ? "People, bots and chats" : "People and bots"}
            </button>
          )}
          {error && (
            <p role="alert" className="min-w-0 flex-1 truncate text-xs text-destructive">
              {error}
            </p>
          )}
          <span className="flex-1" />
          <button
            type="submit"
            aria-label="Send message"
            disabled={sending || (!draft.trim() && !cards.length)}
            className="rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-30"
          >
            {sending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <ArrowUp className="size-4" />
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

function dmCardLabel(agent: AgentInfo): string {
  return dmCardStage({ status: dmCardStatus(agent), filesChanged: agent.changes?.files ?? 0 });
}
