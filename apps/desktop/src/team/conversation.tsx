import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { CompactLayoutContext } from "@/components/compact-layout";
import type { TeamRoomView, TeamMessage, TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import {
  Ellipsis,
  BellOff,
  Check,
  ChevronDown,
  ChevronRight,
  Hash,
  Info,
  Lock,
  MessageSquare,
  Palette,
  Search,
  Settings2,
  SmilePlus,
  UserPlus,
  X,
} from "lucide-react";
import { cn } from "cn";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useApiResource } from "@/data/api-resource";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { AvatarStack, BotAvatar, CustomizeBotDialog, PersonAvatar } from "./avatars";
import { MessageCards } from "./cards";
import { ChannelSettingsDialog } from "./channel-settings";
import { TeamComposer } from "./composer";
import { QUICK_EMOJIS } from "./emojis";
import { ConversationDialog } from "./forms";
import { workspaceContext } from "./machine";
import { ModelLogo } from "./model-logo";
import { needsConfirmation, runOnce, runsHere } from "./actions";
import { AuthorAvatar, MentionText, TeamHeader } from "./parts";
import {
  authorOf,
  useTeamDraft,
  readChannelNotif,
  roomName,
  shortModelName,
  shortTime,
  useTeam,
  writeChannelNotif,
  type ChannelNotif,
} from "./state";

const QUICK_REACTIONS = ["👍", "🔥", "👀", "✅"] as const;

function WorkingRow({
  name,
  appearance,
  size = 28,
}: {
  name: string;
  appearance?: Record<string, unknown> | null | undefined;
  size?: number;
}) {
  return (
    <div className="my-2 flex items-center gap-3 px-2 py-1" aria-live="polite" data-team-working="">
      <BotAvatar name={name} appearance={appearance} size={size} working />
      <span className="team-shimmer text-sm font-medium tracking-tight">Working</span>
    </div>
  );
}

function ReactionBar({
  entries,
  user,
  view,
  onToggle,
}: {
  entries: [string, string[]][];
  user: string | null;
  view: TeamView;
  onToggle: (emoji: string) => void;
}) {
  if (!entries.length) return null;
  const nameOf = (uid: string) =>
    uid === user ? "You" : (view.members.find((m) => m.id === uid)?.name ?? "Member");
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1" data-team-reactions="">
      {entries.map(([emoji, users]) => {
        const mine = !!user && users.includes(user);
        return (
          <button
            key={emoji}
            type="button"
            title={users.map(nameOf).join(", ")}
            onClick={() => onToggle(emoji)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors",
              mine
                ? "border-[var(--link)]/50 bg-[color-mix(in_srgb,var(--link)_14%,transparent)] text-foreground"
                : "border-border/70 bg-muted/40 text-muted-foreground hover:border-border hover:bg-muted",
            )}
          >
            <span>{emoji}</span>
            <span className="font-medium tabular-nums">{users.length}</span>
          </button>
        );
      })}
    </div>
  );
}

function MessageHoverBar({
  onReact,
  onReply,
}: {
  onReact: (emoji: string) => void;
  onReply?: (() => void) | undefined;
}) {
  const compact = useContext(CompactLayoutContext);
  if (compact)
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Message actions"
            className="order-last flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground active:bg-muted"
          >
            <Ellipsis className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {onReply && (
            <DropdownMenuItem className="min-h-11" onSelect={onReply}>
              <MessageSquare />
              Reply in thread
            </DropdownMenuItem>
          )}
          <DropdownMenuLabel>React</DropdownMenuLabel>
          <div className="grid grid-cols-4">
            {QUICK_REACTIONS.map((emoji) => (
              <DropdownMenuItem
                key={emoji}
                aria-label={`React with ${emoji}`}
                onSelect={() => onReact(emoji)}
                className="min-h-11 justify-center text-lg"
              >
                {emoji}
              </DropdownMenuItem>
            ))}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  return (
    <div
      className={cn(
        "pointer-events-auto absolute -top-3.5 right-2 z-10 flex items-center gap-0.5 rounded-lg border bg-popover/95 p-0.5 shadow-sm backdrop-blur-xs transition-opacity",
        "opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100",
      )}
    >
      {QUICK_REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          aria-label={`React with ${emoji}`}
          onClick={() => onReact(emoji)}
          className="flex size-7 items-center justify-center rounded-md text-sm transition-colors hover:bg-muted"
        >
          {emoji}
        </button>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Add reaction"
            title="Add reaction"
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <SmilePlus className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56 p-2">
          <div className="grid grid-cols-8 gap-1">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onReact(emoji)}
                className="flex size-6 items-center justify-center rounded text-base hover:bg-muted"
              >
                {emoji}
              </button>
            ))}
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      {onReply && (
        <button
          type="button"
          aria-label="Reply in thread"
          title="Reply in thread"
          onClick={onReply}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <MessageSquare className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * A channel or direct message:
 * - Channels behave like Slack: top-level messages, hover reaction bar, emoji reaction pills,
 *   threaded replies in a right-hand drawer, and a Slack-style formatting composer.
 * - Agent DMs behave like Grok: clean bubbles, animated working avatar + shimmer, and a simple
 *   model-selector composer.
 */
export function TeamConversation({
  id,
  teamId,
  view,
  machine,
  workspace,
}: {
  id: string;
  teamId: string;
  view: TeamView;
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { user, data, home, go, markSeen, openSettings } = useTeam();
  const room = view.rooms.find((r) => r.id === id);
  const thread = useApiResource("team-room:" + teamId + ":" + id, () => api.teamRoom(teamId, id));
  const conn = useContext(TerminalConnectionContext);
  const [workspaceId, setWorkspaceId] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null),
    [pending, setPending] = useState(false),
    [threadPending, setThreadPending] = useState(false),
    [error, setError] = useState(""),
    [adding, setAdding] = useState(false),
    [customizingBot, setCustomizingBot] = useState(false),
    [channelSettings, setChannelSettings] = useState<"about" | "members" | null>(null),
    [notif, setNotif] = useState<ChannelNotif>(() => readChannelNotif(id, user)),
    [searchOpen, setSearchOpen] = useState(false),
    [searchQuery, setSearchQuery] = useState(""),
    [highlightedId, setHighlightedId] = useState<string | null>(null),
    [details, setDetails] = useState(true);
  const [draft, setDraft, clearDraft] = useTeamDraft(teamId, id, null);
  const [threadDraft, setThreadDraft, clearReply] = useTeamDraft(teamId, id, activeThreadId);
  const retry = useRef({ id: crypto.randomUUID(), key: "" });
  const threadRetry = useRef({ id: crypto.randomUUID(), key: "" });
  const searchInput = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveThreadId(null);
    setSearchOpen(false);
    setSearchQuery("");
    setChannelSettings(null);
    setNotif(readChannelNotif(id, user));
  }, [id, user]);

  useEffect(() => {
    if (searchOpen) requestAnimationFrame(() => searchInput.current?.focus());
  }, [searchOpen]);

  useEffect(() => {
    const i = setInterval(() => {
      if (document.visibilityState === "visible") void thread.resource.load(0, true);
    }, 2500);
    return () => clearInterval(i);
  }, [thread.resource]);

  const [older, setOlder] = useState<TeamRoomView[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const before = older.length ? older.at(-1)?.before : thread.data?.before;
  const loadEarlier = async () => {
    if (!before || loadingHistory) return;
    setLoadingHistory(true);
    setError("");
    try {
      const page = await api.teamRoom(teamId, id, before);
      setOlder((previous) => [...previous, page]);
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setLoadingHistory(false);
    }
  };
  const history = useMemo(() => {
    const pages = thread.data ? [thread.data, ...older] : older;
    const messages = new Map<string, TeamMessage>(),
      reactions: TeamRoomView["reactions"] = [];
    for (const page of pages) {
      const added = new Set<string>();
      for (const message of page.messages)
        if (!messages.has(message.id)) {
          messages.set(message.id, message);
          added.add(message.id);
        }
      reactions.push(...page.reactions.filter((r) => added.has(r.messageId)));
    }
    return {
      messages: [...messages.values()].sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id),
      ),
      reactions,
      actions: [
        ...new Map(
          [...pages].reverse().flatMap((p) => p.actions.map((a) => [a.id, a] as const)),
        ).values(),
      ],
    };
  }, [older, thread.data]);
  const { messages: allMessages, reactions: allReactions } = history;
  const lastAt = allMessages.at(-1)?.createdAt ?? room?.lastAt ?? null;

  const { topMessages, repliesByThread, messageById } = useMemo(() => {
    const top: TeamMessage[] = [];
    const byThread = new Map<string, TeamMessage[]>();
    const byId = new Map<string, TeamMessage>();
    for (const m of allMessages) {
      byId.set(m.id, m);
      if (m.threadId) {
        const list = byThread.get(m.threadId) ?? [];
        list.push(m);
        byThread.set(m.threadId, list);
      } else {
        top.push(m);
      }
    }
    return { topMessages: top, repliesByThread: byThread, messageById: byId };
  }, [allMessages]);

  const reactionsByMessage = useMemo(() => {
    const map = new Map<string, Map<string, string[]>>();
    for (const r of allReactions) {
      let perEmoji = map.get(r.messageId);
      if (!perEmoji) {
        perEmoji = new Map();
        map.set(r.messageId, perEmoji);
      }
      const list = perEmoji.get(r.emoji) ?? [];
      if (!list.includes(r.userId)) list.push(r.userId);
      perEmoji.set(r.emoji, list);
    }
    return map;
  }, [allReactions]);

  // A machine action is drawn once, under the message that asked for it.
  const actionHome = new Map<string, string>();
  for (const m of allMessages)
    for (const c of m.cards)
      if (c.kind === "action" && !actionHome.has(c.id)) actionHome.set(c.id, m.id);
  const cardsOf = (m: TeamMessage) =>
    m.cards.filter((c) => c.kind !== "action" || actionHome.get(c.id) === m.id);

  const latestTopId = topMessages.at(-1)?.id;
  useEffect(() => markSeen(id, lastAt), [id, lastAt, markSeen]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [latestTopId, thread.data?.turns.length]);
  const activeReplyCount = activeThreadId ? (repliesByThread.get(activeThreadId)?.length ?? 0) : 0;
  useEffect(() => {
    if (activeThreadId) threadEnd.current?.scrollIntoView({ block: "nearest" });
  }, [activeThreadId, activeReplyCount]);

  const roomActions = thread.data?.actions;
  useEffect(() => {
    for (const action of roomActions ?? [])
      if (!needsConfirmation(action) && runsHere(action, machine, workspace, conn))
        runOnce(action, machine, conn, () => thread.refresh());
  }, [roomActions, conn, machine, workspace, thread]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    return allMessages
      .filter((m) => m.text.toLowerCase().includes(normalizedQuery))
      .slice()
      .reverse();
  }, [allMessages, normalizedQuery]);

  const jumpToMessage = (m: TeamMessage) => {
    if (m.threadId) setActiveThreadId(m.threadId);
    setHighlightedId(m.id);
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-team-message="${CSS.escape(m.id)}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    window.setTimeout(() => {
      setHighlightedId((cur) => (cur === m.id ? null : cur));
    }, 1800);
  };

  if (!room) return <p className="p-6 text-muted-foreground">This conversation is unavailable.</p>;

  const project = workspace?.projects.find((p) => p.id === workspaceId);
  const picker =
    room.bots.length && workspace?.projects.length ? (
      <label className="mb-1.5 flex items-center gap-2 text-xs text-muted-foreground">
        Bot workspace
        <select
          aria-label="Bot workspace"
          className="max-w-[60%] truncate rounded-md border bg-background px-2 py-1 text-foreground"
          value={project?.id ?? ""}
          onChange={(event) => setWorkspaceId(event.target.value)}
        >
          <option value="">No local workspace</option>
          {workspace.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
    ) : null;
  const bot = room.kind === "dm" ? view.bots.find((b) => room.bots.includes(b.id)) : undefined;
  const name = roomName(room, view, user);

  const sendMessage = async (text: string, threadId: string | null) => {
    const busy = threadId ? threadPending : pending;
    if (!text.trim() || busy) return;
    const handles = new Set(
      [...text.matchAll(/(?:^|\s)@((?:bot:)?[\p{L}\p{M}\p{N}_'-]+)/giu)].map((m) =>
        m[1]?.toLowerCase(),
      ),
    );
    const targetsBot =
      !!bot ||
      view.bots.some(
        (b) =>
          room.bots.includes(b.id) &&
          (handles.has("bot:" + b.name) ||
            (handles.has(b.name) &&
              !view.members.some(
                (m) =>
                  (room.visibility === "public" || room.people.includes(m.id)) &&
                  m.name.trim().split(/\s+/)[0]?.toLowerCase() === b.name,
              ))),
      );
    const binding =
      project && targetsBot
        ? { machine, project: project.id, layout: workspaceContext(project) }
        : null;
    const ref = threadId ? threadRetry : retry;
    const key = JSON.stringify([text, binding, threadId]);
    if (key !== ref.current.key) ref.current = { key, id: crypto.randomUUID() };
    if (threadId) setThreadPending(true);
    else setPending(true);
    setError("");
    try {
      await api.sendTeamMessage(teamId, id, {
        id: ref.current.id,
        text,
        binding,
        ...(threadId ? { threadId } : {}),
      });
      if (threadId) clearReply();
      else clearDraft();
      ref.current.key = "";
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      if (threadId) setThreadPending(false);
      else setPending(false);
      await Promise.all([thread.refresh(), data.refresh(), home.refresh()]);
    }
  };

  const toggleReaction = (messageId: string, emoji: string) => {
    setError("");
    void api
      .teamCommand(teamId, { kind: "react", roomId: id, messageId, emoji })
      .then(() => thread.refresh())
      .catch((e) => setError(describeAuthError(e)));
  };

  const cardProps = {
    view,
    actions: history.actions,
    machine,
    workspace,
    connection: conn,
    onSettled: () => Promise.all([thread.refresh(), data.refresh()]),
  };

  const workingTurns = (thread.data?.turns ?? []).filter((t) => t.status === "reserved");
  const mainWorking = workingTurns.filter((t) => !messageById.get(t.messageId)?.threadId);
  const threadWorking = activeThreadId
    ? workingTurns.filter((t) => messageById.get(t.messageId)?.threadId === activeThreadId)
    : [];

  const people = view.members.filter((m) => room.people.includes(m.id));
  const bots = view.bots.filter((b) => room.bots.includes(b.id));
  const activeParent = activeThreadId ? messageById.get(activeThreadId) : undefined;
  const activeReplies = activeThreadId ? (repliesByThread.get(activeThreadId) ?? []) : [];

  const updateBotModel = (botId: string, currentModel: string, next: string) => {
    if (next === currentModel) return;
    setError("");
    void api
      .teamCommand(teamId, { kind: "configure_bot", botId, model: next })
      .then(() => data.refresh())
      .catch((e) => setError(describeAuthError(e)));
  };

  const renderChannelMessage = (
    m: TeamMessage,
    previous: TeamMessage | undefined,
    options: { allowReply: boolean },
  ) => {
    const author = authorOf(view, m);
    const grouped =
      !!previous &&
      previous.botId === m.botId &&
      previous.userId === m.userId &&
      Date.parse(m.createdAt) - Date.parse(previous.createdAt) < 5 * 60_000;
    const reactions = [...(reactionsByMessage.get(m.id)?.entries() ?? [])];
    const replies = options.allowReply ? (repliesByThread.get(m.id) ?? []) : [];
    const uniqueRepliers = replies.reduce<{ key: string; author: ReturnType<typeof authorOf> }[]>(
      (acc, r) => {
        const a = authorOf(view, r);
        const key = a ? a.kind + ":" + a.id : "?";
        if (!acc.some((x) => x.key === key)) acc.push({ key, author: a });
        return acc;
      },
      [],
    );

    return (
      <article
        key={m.id}
        data-team-message={m.id}
        className={cn(
          "group/msg relative flex gap-3 rounded-lg px-2.5 transition-colors hover:bg-muted/35",
          grouped ? "py-0.5" : "mt-2 py-1.5",
          highlightedId === m.id && "bg-[color-mix(in_srgb,var(--link)_14%,transparent)]",
        )}
      >
        <MessageHoverBar
          onReact={(emoji) => toggleReaction(m.id, emoji)}
          onReply={options.allowReply ? () => setActiveThreadId(m.id) : undefined}
        />
        <div className="w-8 shrink-0 pt-0.5">
          {!grouped && <AuthorAvatar author={author} size={32} />}
        </div>
        <div className="min-w-0 flex-1">
          {!grouped && (
            <header className="mb-0.5 flex items-baseline gap-2">
              <span className="font-semibold">
                {author
                  ? author.kind === "bot"
                    ? "@" + author.name
                    : author.name
                  : "Former member"}
              </span>
              {author?.kind === "bot" && (
                <span className="rounded bg-muted px-1.5 py-px text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                  Bot
                </span>
              )}
              <time className="text-xs text-muted-foreground">{shortTime(m.createdAt)}</time>
            </header>
          )}
          {m.text && (
            <div className="text-[14.5px] leading-relaxed break-words">
              <MentionText text={m.text} view={view} />
            </div>
          )}
          <MessageCards cards={cardsOf(m)} {...cardProps} />
          <ReactionBar
            entries={reactions}
            user={user}
            view={view}
            onToggle={(emoji) => toggleReaction(m.id, emoji)}
          />
          {replies.length > 0 && (
            <button
              type="button"
              data-team-thread-summary={m.id}
              onClick={() => setActiveThreadId(m.id)}
              className="group/thread mt-1.5 inline-flex max-w-full items-center gap-2 rounded-lg border border-transparent px-1.5 py-1 text-xs transition-colors hover:border-border/70 hover:bg-card"
            >
              <AvatarStack>
                {uniqueRepliers.slice(0, 4).map((r) => (
                  <AuthorAvatar key={r.key} author={r.author} size={18} />
                ))}
              </AvatarStack>
              <span className="font-semibold text-[var(--link)] group-hover/thread:underline">
                {replies.length} {replies.length === 1 ? "reply" : "replies"}
              </span>
              <span className="text-muted-foreground">
                Last reply {shortTime(replies.at(-1)?.createdAt ?? m.createdAt)}
              </span>
              <ChevronRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover/thread:opacity-100" />
            </button>
          )}
        </div>
      </article>
    );
  };

  const header = (
    <TeamHeader
      icon={
        room.kind === "channel" ? (
          room.visibility === "private" ? (
            <Lock className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <Hash className="size-4 shrink-0 text-muted-foreground" />
          )
        ) : bot ? (
          <BotAvatar name={bot.name} appearance={bot.appearance} size={20} />
        ) : (
          <PersonAvatar id={people.find((p) => p.id !== user)?.id ?? id} name={name} size={20} />
        )
      }
      title={
        room.kind === "channel" ? (
          <button
            type="button"
            onClick={() => setChannelSettings("about")}
            className="inline-flex max-w-full items-center gap-1 rounded-md px-1 py-0.5 text-left hover:bg-muted"
            aria-label={`Channel settings for ${name}`}
          >
            <span className="truncate">{name}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            {notif === "muted" && (
              <BellOff
                className="size-3.5 shrink-0 text-muted-foreground"
                aria-label="Notifications muted"
              />
            )}
          </button>
        ) : (
          name
        )
      }
      detail={
        bot
          ? bot.owner === user
            ? "Your bot"
            : ownerName(view, bot.owner) + "’s bot"
          : room.kind === "channel" && room.topic
            ? room.topic
            : undefined
      }
    >
      <Button
        variant={searchOpen ? "secondary" : "ghost"}
        size="icon-sm"
        aria-label="Search conversation"
        aria-pressed={searchOpen}
        title="Search messages"
        onClick={() => {
          setSearchOpen((v) => {
            if (v) setSearchQuery("");
            return !v;
          });
        }}
      >
        <Search className="size-4" />
      </Button>
      {bot ? (
        <Button
          variant="ghost"
          size="sm"
          className="max-lg:hidden"
          onClick={() => setDetails(!details)}
        >
          <Info />
          {details ? "Hide details" : "Details"}
        </Button>
      ) : (
        <>
          {room.kind === "channel" ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Members"
                onClick={() => setChannelSettings("members")}
              >
                <AvatarStack>
                  {people.slice(0, 4).map((p) => (
                    <PersonAvatar key={p.id} id={p.id} name={p.name} size={20} />
                  ))}
                  {bots.slice(0, 3).map((b) => (
                    <BotAvatar key={b.id} name={b.name} appearance={b.appearance} size={20} />
                  ))}
                </AvatarStack>
                <span className="tabular-nums">{people.length + bots.length}</span>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Add people or bots"
                title="Add people or bots"
                onClick={() => setAdding(true)}
              >
                <UserPlus className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Channel settings"
                title="Channel settings"
                onClick={() => setChannelSettings("about")}
              >
                <Settings2 className="size-4" />
              </Button>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label="Members">
                  <AvatarStack>
                    {people.slice(0, 4).map((p) => (
                      <PersonAvatar key={p.id} id={p.id} name={p.name} size={20} />
                    ))}
                  </AvatarStack>
                  <span className="tabular-nums">{people.length}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>In this conversation</DropdownMenuLabel>
                {people.map((p) => (
                  <DropdownMenuItem key={p.id}>
                    <PersonAvatar id={p.id} name={p.name} size={20} />
                    {p.name}
                    {p.id === user && <span className="text-muted-foreground">(you)</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
    </TeamHeader>
  );

  return (
    <section className="relative isolate flex h-full min-h-0">
      <div
        className={cn("flex min-w-0 flex-1 flex-col", activeParent && !bot && "max-sm:invisible")}
      >
        {header}
        {searchOpen && (
          <div className="border-b bg-muted/25 px-3 py-2 sm:px-4" data-team-search="">
            <div className="mx-auto max-w-3xl">
              <div className="flex items-center gap-2">
                <Search className="size-3.5 shrink-0 text-muted-foreground" />
                <Input
                  ref={searchInput}
                  type="search"
                  aria-label="Search messages"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      setSearchOpen(false);
                      setSearchQuery("");
                    }
                  }}
                  placeholder={
                    room.kind === "channel" ? `Search in #${name}…` : `Search in ${name}…`
                  }
                  className="h-8 border-0 bg-transparent px-0 text-ui shadow-none focus-visible:ring-0"
                />
                {normalizedQuery && (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {searchMatches.length} {searchMatches.length === 1 ? "match" : "matches"}
                  </span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Close search"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchQuery("");
                  }}
                >
                  <X className="size-3.5" />
                </Button>
              </div>
              {normalizedQuery && (
                <div className="mt-1.5 max-h-52 divide-y overflow-y-auto rounded-lg border bg-background">
                  {searchMatches.length > 0 ? (
                    searchMatches.map((m) => {
                      const author = authorOf(view, m);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => jumpToMessage(m)}
                          className="flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/50"
                        >
                          <AuthorAvatar author={author} size={20} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 text-xs">
                              <span className="font-medium">
                                {author
                                  ? author.kind === "bot"
                                    ? "@" + author.name
                                    : author.name
                                  : "Former member"}
                              </span>
                              {m.threadId && (
                                <span className="rounded bg-muted px-1 py-px text-[10px] text-muted-foreground">
                                  in thread
                                </span>
                              )}
                              <span className="text-muted-foreground">
                                {shortTime(m.createdAt)}
                              </span>
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                              {m.text}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <p className="px-3 py-2.5 text-xs text-muted-foreground">
                      No messages match “{searchQuery.trim()}”.
                      {before && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void loadEarlier()}
                          disabled={loadingHistory}
                        >
                          Search earlier messages
                        </Button>
                      )}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        <div role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto">
          {before && (
            <div className="flex justify-center py-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={loadingHistory}
                onClick={() => void loadEarlier()}
              >
                {loadingHistory ? "Loading…" : "Load earlier messages"}
              </Button>
            </div>
          )}
          <div className="mx-auto max-w-3xl px-3 py-4 sm:px-6 sm:py-5">
            {bot && (
              <div className="flex flex-col items-center gap-2 pt-4 pb-6 text-center">
                {bot.owner === user ? (
                  <button
                    type="button"
                    aria-label={`Customize @${bot.name} character`}
                    onClick={() => setCustomizingBot(true)}
                    className="rounded-2xl p-1 transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <BotAvatar
                      name={bot.name}
                      appearance={bot.appearance}
                      size={64}
                      animate
                      working={mainWorking.length > 0}
                    />
                  </button>
                ) : (
                  <BotAvatar
                    name={bot.name}
                    appearance={bot.appearance}
                    size={64}
                    animate
                    working={mainWorking.length > 0}
                  />
                )}
                <div className="text-lg font-semibold">@{bot.name}</div>
                <p className="max-w-md text-ui text-muted-foreground">{bot.instructions}</p>
                {thread.data && !topMessages.length && !draft && (
                  <div
                    aria-label="Suggested messages"
                    role="group"
                    className="mt-3 flex max-w-md flex-wrap justify-center gap-2"
                  >
                    {[
                      "What’s in review?",
                      "Summarize the latest team notes",
                      "Help me plan my next task",
                    ].map((prompt) => (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        key={prompt}
                        onClick={() => setDraft(prompt)}
                      >
                        {prompt}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {!topMessages.length && !bot && (
              <div className="py-10 text-center">
                <p className="text-ui text-muted-foreground">
                  {room.kind === "channel"
                    ? "This is the start of #" + name + ". Type @ to mention teammates or bots."
                    : "This is the start of your conversation with " + name + "."}
                </p>
                {room.kind === "channel" && room.description && (
                  <p className="mx-auto mt-1.5 max-w-md text-xs text-muted-foreground/80">
                    {room.description}
                  </p>
                )}
              </div>
            )}
            {topMessages.map((m, i) => {
              if (bot) {
                // In a 1-on-1 bot DM, any message without botId is from the person, never the bot.
                const mine = !m.botId;
                return (
                  <div
                    key={m.id}
                    data-team-message={m.id}
                    className={cn(
                      "my-2.5 flex items-end gap-2.5 rounded-xl px-1.5 py-0.5 transition-colors",
                      mine && "justify-end",
                      highlightedId === m.id &&
                        "bg-[color-mix(in_srgb,var(--link)_14%,transparent)]",
                    )}
                  >
                    {!mine && <BotAvatar name={bot.name} appearance={bot.appearance} size={26} />}
                    <div
                      className={cn("flex max-w-[80%] min-w-0 flex-col gap-2", mine && "items-end")}
                    >
                      {m.text && (
                        <div
                          className={cn(
                            "rounded-2xl px-4 py-2.5 text-[14.5px] leading-relaxed break-words",
                            mine ? "rounded-br-md bg-muted" : "rounded-bl-md border bg-card",
                          )}
                        >
                          <MentionText text={m.text} view={view} />
                        </div>
                      )}
                      <MessageCards cards={cardsOf(m)} {...cardProps} />
                    </div>
                  </div>
                );
              }
              return renderChannelMessage(m, topMessages[i - 1], { allowReply: true });
            })}
            {mainWorking.map((t) => {
              const b = view.bots.find((x) => x.id === t.botId);
              return (
                <WorkingRow
                  key={t.id}
                  name={b?.name ?? "bot"}
                  appearance={b?.appearance}
                  size={bot ? 28 : 30}
                />
              );
            })}
            <div ref={end} />
          </div>
        </div>
        <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-4">
          {!!(error || thread.error) && (
            <p role="alert" className="mb-2 text-xs text-destructive">
              {error || describeAuthError(thread.error)}
            </p>
          )}
          {picker}
          <TeamComposer
            mode={bot ? "agent" : "slack"}
            room={room}
            view={view}
            user={user}
            model={bot && bot.owner === user ? bot.model : undefined}
            models={bot && bot.owner === user ? home.data?.models : undefined}
            onModel={
              bot && bot.owner === user
                ? (next) => updateBotModel(bot.id, bot.model, next)
                : undefined
            }
            draft={draft}
            onDraft={setDraft}
            pending={pending}
            onSend={() => void sendMessage(draft, null)}
            placeholder={
              bot
                ? "Message @" + bot.name
                : room.kind === "channel"
                  ? "Message #" + name
                  : "Message " + name
            }
          />
        </div>
      </div>

      {!bot && activeParent && (
        <aside
          aria-label="Thread"
          data-team-thread-panel=""
          className="flex w-full max-w-md shrink-0 flex-col border-l bg-background max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-xl max-sm:max-w-none max-sm:border-l-0 lg:w-[400px]"
        >
          <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
            <h3 className="text-ui font-semibold">Thread</h3>
            <span className="truncate text-xs text-muted-foreground">
              {room.kind === "channel" ? "#" + name : name}
            </span>
            <span className="flex-1" />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close thread"
              onClick={() => setActiveThreadId(null)}
            >
              <X />
            </Button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {renderChannelMessage(activeParent, undefined, { allowReply: false })}
            <div className="my-3 flex items-center gap-3 px-2">
              <span className="text-xs font-medium text-muted-foreground">
                {activeReplies.length} {activeReplies.length === 1 ? "reply" : "replies"}
              </span>
              <span className="h-px flex-1 bg-border/70" />
            </div>
            {activeReplies.map((r, i) =>
              renderChannelMessage(r, activeReplies[i - 1], { allowReply: false }),
            )}
            {threadWorking.map((t) => {
              const b = view.bots.find((x) => x.id === t.botId);
              return (
                <WorkingRow
                  key={t.id}
                  name={b?.name ?? "bot"}
                  appearance={b?.appearance}
                  size={28}
                />
              );
            })}
            <div ref={threadEnd} />
          </div>
          <div className="border-t px-3 py-3">
            {picker}
            <TeamComposer
              mode="slack"
              compact
              room={room}
              view={view}
              user={user}
              draft={threadDraft}
              onDraft={setThreadDraft}
              pending={threadPending}
              onSend={() => void sendMessage(threadDraft, activeParent.id)}
              placeholder="Reply…"
            />
          </div>
        </aside>
      )}

      {bot && details && (
        <aside
          aria-label="Bot details"
          data-team-bot-details=""
          className="hidden w-80 shrink-0 flex-col border-l bg-background lg:flex"
        >
          <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
            <h3 className="text-ui font-semibold">Bot details</h3>
            <span className="flex-1" />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close bot details"
              onClick={() => setDetails(false)}
            >
              <X className="size-4" />
            </Button>
          </header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
            <div className="flex flex-col items-center gap-1.5 rounded-xl border bg-card/60 px-4 py-5 text-center">
              <BotAvatar
                name={bot.name}
                appearance={bot.appearance}
                size={60}
                animate
                working={mainWorking.length > 0}
              />
              <div className="mt-1 flex items-center gap-1.5 font-semibold">
                <span>@{bot.name}</span>
                <span className="rounded bg-muted px-1.5 py-px text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                  Bot
                </span>
              </div>
              <div className="text-xs text-muted-foreground">
                {bot.owner === user ? "Your bot" : ownerName(view, bot.owner) + "’s bot"}
              </div>
              {bot.owner === user && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => setCustomizingBot(true)}
                >
                  <Palette className="size-3.5" />
                  Customize character
                </Button>
              )}
            </div>

            <DetailCard label="Model">
              {bot.owner === user && (home.data?.models.length ?? 0) > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label="Change bot model"
                      className="h-9 w-full justify-between px-2.5 font-normal"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <ModelLogo model={bot.model} size={15} />
                        <span className="truncate font-mono text-xs">
                          {shortModelName(bot.model)}
                        </span>
                      </span>
                      <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-72">
                    {(home.data?.models ?? []).map((m) => (
                      <DropdownMenuItem
                        key={m}
                        className="gap-2"
                        onSelect={() => updateBotModel(bot.id, bot.model, m)}
                      >
                        <ModelLogo model={m} size={14} />
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">
                          {shortModelName(m)}
                        </span>
                        <Check
                          className={cn("size-3.5 shrink-0", m !== bot.model && "invisible")}
                        />
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-2.5 py-2">
                  <ModelLogo model={bot.model} size={15} />
                  <span className="truncate font-mono text-xs">{shortModelName(bot.model)}</span>
                </div>
              )}
            </DetailCard>

            <DetailCard label="Job">
              <p className="text-ui leading-relaxed text-foreground/90">{bot.instructions}</p>
            </DetailCard>

            <DetailCard label="Access">
              <ul className="space-y-1.5">
                {[
                  ...new Set([bot.owner, ...bot.sharedWith, ...(bot.canDm && user ? [user] : [])]),
                ].map((pid) => {
                  const memberName = ownerName(view, pid);
                  return (
                    <li key={pid} className="flex items-center gap-2 text-ui">
                      <PersonAvatar id={pid} name={memberName} size={20} />
                      <span className="min-w-0 flex-1 truncate">
                        {pid === user ? "You" : memberName}
                      </span>
                      {pid === bot.owner && (
                        <span className="text-xs text-muted-foreground">Owner</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </DetailCard>

            <DetailCard label="Channels">
              {(() => {
                const botChannels = view.rooms.filter(
                  (r) => r.kind === "channel" && r.bots.includes(bot.id),
                );
                if (!botChannels.length) {
                  return <p className="text-xs text-muted-foreground">Not in any channels yet.</p>;
                }
                return (
                  <div className="flex flex-wrap gap-1.5">
                    {botChannels.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => go("room", c.id)}
                        className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-1 text-xs font-medium transition-colors hover:bg-muted"
                      >
                        {c.visibility === "private" ? (
                          <Lock className="size-3 text-muted-foreground" />
                        ) : (
                          <Hash className="size-3 text-muted-foreground" />
                        )}
                        {c.name}
                      </button>
                    ))}
                  </div>
                );
              })()}
            </DetailCard>

            <p className="px-1 text-xs leading-relaxed text-muted-foreground">
              Replies use your credits. Tasks and notes are shared with the team. Choose a workspace
              to let this bot run local actions with your accounts.
            </p>
            {bot.owner === user && (
              <Button variant="outline" size="sm" className="w-full" onClick={openSettings}>
                Manage in team settings
              </Button>
            )}
          </div>
        </aside>
      )}
      {adding && <ConversationDialog mode="add" roomId={id} onClose={() => setAdding(false)} />}
      {customizingBot && bot && bot.owner === user && (
        <CustomizeBotDialog
          botName={bot.name}
          initialAppearance={bot.appearance}
          onSave={async (appearance) => {
            await api.teamCommand(teamId, { kind: "configure_bot", botId: bot.id, appearance });
            await data.refresh();
          }}
          onClose={() => setCustomizingBot(false)}
        />
      )}
      {channelSettings && room.kind === "channel" && (
        <ChannelSettingsDialog
          teamId={teamId}
          room={room}
          view={view}
          initialTab={channelSettings}
          notif={notif}
          onNotif={(next) => {
            setNotif(next);
            writeChannelNotif(room.id, next, user);
          }}
          onAddMembers={() => setAdding(true)}
          onClose={() => setChannelSettings(null)}
        />
      )}
    </section>
  );
}

function ownerName(view: TeamView, id: string) {
  return view.members.find((m) => m.id === id)?.name ?? "a teammate";
}
function DetailCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="px-0.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        {label}
      </div>
      <div>{children}</div>
    </div>
  );
}
