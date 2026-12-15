import {
  Fragment,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { EditMessage, MessageActions, type MessageAction } from "./message-actions";
import type { TeamRoomView, TeamMessage, TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import {
  Star,
  ArrowDown,
  Bookmark,
  Pin,
  BellOff,
  ChevronRight,
  Hash,
  Lock,
  Search,
  Settings,
  UserPlus,
  X,
} from "lucide-react";
import { cn } from "cn";
import { AgentMarkdown } from "@/agents/markdown";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { AgentHeader } from "@/components/ui/agent-header";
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
import { BotSettings } from "./bot-settings";
import { MessageCards } from "./cards";
import { ChannelSettingsDialog } from "./channel-settings";
import { canStreamReplies, StreamingReply, WorkingRow } from "./streaming-reply";
import { TypingIndicator } from "./typing-indicator";
import { addressedBots } from "./credits";
import { TeamComposer } from "./composer";

import { ConversationDialog } from "./forms";
import { displacedPage, type HistoryPage } from "./history";
import { needsConfirmation, runOnce, runsHere } from "./actions";
import { AuthorAvatar, MentionText, TeamHeader } from "./parts";
import {
  authorOf,
  TeamBindingContext,
  useTeamDraft,
  readChannelNotif,
  roomName,
  shortTime,
  useTeam,
  writeChannelNotif,
  type ChannelNotif,
} from "./state";
import { ScrollEdgeBlur } from "@/components/ui/edge-blur";
import { OwnMessage } from "@/components/ui/own-message";
import { BotBubble, BubbleArticle, BubbleRow, TimeDivider } from "./bot-bubbles";
import { startsStretch } from "./bubble-time";
import { ownBubbleClass } from "./bubble-classes";
import { useBotColor } from "./bot-color";

/** Two messages in a row from the same author, the same day, within five minutes: one group. */
function sameGroup(previous: TeamMessage | undefined, m: TeamMessage | undefined) {
  return (
    !!previous &&
    !!m &&
    !m.pinnedAt &&
    !previous.deletedAt &&
    !m.deletedAt &&
    day(previous.createdAt) === day(m.createdAt) &&
    previous.botId === m.botId &&
    previous.userId === m.userId &&
    Date.parse(m.createdAt) - Date.parse(previous.createdAt) < 5 * 60_000
  );
}

function day(at: string) {
  const date = new Date(at);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  return date.toDateString() === today.toDateString()
    ? "Yesterday"
    : date.toLocaleDateString(undefined, {
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

// Draft edits and room polls should not parse the entire transcript again.
const BotAnswer = memo(AgentMarkdown);
// A message being sent outside a bot's conversation: today's bubble on the 16px radius.
const sendingClass =
  "ml-auto w-fit max-w-[86%] rounded-ds-lg bg-fill-control px-ds-4 py-ds-2 text-ui leading-[24px] wrap-anywhere";
interface Sending {
  id: string;
  draft: { text: string };
  threadId: string | null;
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
    <div className="mt-ds-2 flex flex-wrap items-center gap-ds-1" data-team-reactions="">
      {entries.map(([emoji, users]) => {
        const mine = !!user && users.includes(user);
        return (
          <button
            key={emoji}
            type="button"
            aria-pressed={mine}
            aria-label={emoji + " " + users.length + ", " + users.map(nameOf).join(", ")}
            title={users.map(nameOf).join(", ")}
            onClick={() => onToggle(emoji)}
            className={cn(
              "inline-flex h-6 items-center gap-ds-1 rounded-ds-pill px-ds-2 text-xs transition-colors duration-(--ds-motion-duration-hover) outline-none focus-visible:ring-1 focus-visible:ring-focus",
              mine
                ? "bg-fill-active text-fg-primary ring-1 ring-fg-primary ring-inset"
                : "bg-fill-control text-fg-secondary hover:bg-fill-active",
            )}
          >
            <span className="text-sm">{emoji}</span>
            <span className="font-medium tabular-nums">{users.length}</span>
          </button>
        );
      })}
    </div>
  );
}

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
  const { user, data, home, markSeen, seen, starred, toggleStar, place } = useTeam();
  const room = view.rooms.find((r) => r.id === id);
  const bot = room?.kind === "dm" ? view.bots.find((b) => room.bots.includes(b.id)) : undefined;
  // Your messages to a bot sit in its colour (the colour of its avatar).
  const botColor = useBotColor(bot?.name, bot?.appearance);
  const thread = useApiResource("team-room:" + teamId + ":" + id, () => api.teamRoom(teamId, id));
  const conn = useContext(TerminalConnectionContext);
  const target = useContext(TeamBindingContext);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null),
    [pending, setPending] = useState<Sending | null>(null),
    [threadPending, setThreadPending] = useState<Sending | null>(null),
    [error, setError] = useState(""),
    [adding, setAdding] = useState(false),
    [customizingBot, setCustomizingBot] = useState(false),
    [channelSettings, setChannelSettings] = useState<"about" | "members" | null>(null),
    [notif, setNotif] = useState<ChannelNotif>(() => readChannelNotif(id, user)),
    [searchOpen, setSearchOpen] = useState(false),
    [searchQuery, setSearchQuery] = useState(""),
    [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [entry, setDraft, clearDraft, readDraft] = useTeamDraft(teamId, id, null);
  const [threadEntry, setThreadDraft, clearReply, readReply] = useTeamDraft(
    teamId,
    id,
    activeThreadId,
  );
  // Keep the submitted draft until acknowledgement. Typing the same text again is a new draft.
  const draft = bot && entry === pending?.draft ? "" : (entry?.text ?? "");
  const threadDraft = bot && threadEntry === threadPending?.draft ? "" : (threadEntry?.text ?? "");
  const retry = useRef({ id: crypto.randomUUID(), key: "" });
  const threadRetry = useRef({ id: crypto.randomUUID(), key: "" });
  const composer = useRef<HTMLTextAreaElement>(null);
  const threadComposer = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [wasSeen] = useState(() => seen[id]);
  const [away, setAway] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const nearEnd = useRef(true);
  const nearThreadEnd = useRef(true);
  const end = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveThreadId(null);
    setEditing(null);
    setArchive(null);
    setSearchOpen(false);
    setSearchQuery("");
    setChannelSettings(null);
    setNotif(readChannelNotif(id, user));
  }, [id, user]);

  useEffect(() => {
    if (searchOpen) requestAnimationFrame(() => searchInput.current?.focus());
  }, [searchOpen]);

  const pollingReply = !canStreamReplies && thread.data?.turns.some((turn) => turn.stream);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void thread.resource.load(0, true);
    };
    // A cached room can predate a turn that started while another room was open.
    refresh();
    const i = setInterval(refresh, pollingReply ? 500 : 2500);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(i);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [thread.resource, pollingReply]);

  const [editing, setEditing] = useState<string | null>(null);
  const [pendingReactions, setPendingReactions] = useState<
    { messageId: string; emoji: string; active: boolean }[]
  >([]);
  // Once someone requests history, the live page and the older pages must stay contiguous,
  // even if a poll lands while that first history request is in flight.
  const [archive, setArchive] = useState<{ live: TeamRoomView; older: HistoryPage[] } | null>(null);
  if (archive && archive.live !== thread.data) {
    const live = thread.data;
    const displaced = live && displacedPage(archive.live, live);
    setArchive(live && { live, older: displaced ? [displaced, ...archive.older] : archive.older });
  }
  const older = archive?.older;
  const [loadingHistory, setLoadingHistory] = useState(false);
  const before = older?.length ? older.at(-1)?.page.before : thread.data?.before;
  const loadEarlier = async () => {
    if (!before || loadingHistory || !thread.data) return;
    if (!archive) setArchive({ live: thread.data, older: [] });
    setLoadingHistory(true);
    setError("");
    try {
      const page = await api.teamRoom(teamId, id, before);
      setArchive(
        (current) => current && { ...current, older: [...current.older, { cursor: before, page }] },
      );
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setLoadingHistory(false);
    }
  };
  const history = useMemo(() => {
    const pages = older?.map((entry) => entry.page) ?? [];
    if (thread.data) pages.unshift(thread.data);
    const messages = new Map<string, TeamMessage>(),
      reactions: TeamRoomView["reactions"] = [];
    const savedIds = new Set<string>();
    for (const page of pages) {
      const added = new Set<string>();
      const saved = new Set(page.savedIds);
      for (const message of page.messages)
        if (!messages.has(message.id)) {
          messages.set(message.id, message);
          added.add(message.id);
          if (saved.has(message.id)) savedIds.add(message.id);
        }
      reactions.push(...page.reactions.filter((r) => added.has(r.messageId)));
    }
    return {
      messages: [...messages.values()].sort(
        (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id),
      ),
      savedIds,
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
    if (user)
      for (const { messageId, emoji, active } of pendingReactions) {
        const perEmoji = map.get(messageId) ?? new Map<string, string[]>();
        const others = (perEmoji.get(emoji) ?? []).filter((id) => id !== user);
        if (active) others.push(user);
        if (others.length) perEmoji.set(emoji, others);
        else perEmoji.delete(emoji);
        map.set(messageId, perEmoji);
      }
    return map;
  }, [allReactions, pendingReactions, user]);

  // A machine action is drawn once, under the message that asked for it.
  const actionHome = new Map<string, string>();
  for (const m of allMessages)
    for (const c of m.cards)
      if (c.kind === "action" && !actionHome.has(c.id)) actionHome.set(c.id, m.id);
  const cardsOf = (m: TeamMessage) =>
    m.cards.filter((c) => c.kind !== "action" || actionHome.get(c.id) === m.id);

  const workingTurns = (thread.data?.turns ?? []).filter((t) => t.status === "reserved");
  const mainWorking = workingTurns.filter((t) => !messageById.get(t.messageId)?.threadId);
  const threadWorking = activeThreadId
    ? workingTurns.filter((t) => messageById.get(t.messageId)?.threadId === activeThreadId)
    : [];

  // Keep one indicator from submission through the first poll, even if a poll beats the POST.
  const sending = bot && pending && !messageById.has(pending.id) ? pending : null;
  const sendingReply =
    bot &&
    threadPending &&
    threadPending.threadId === activeThreadId &&
    !messageById.has(threadPending.id)
      ? threadPending
      : null;

  const latestTopId = topMessages.at(-1)?.id;
  const firstNew = wasSeen
    ? topMessages.find((m) => Date.parse(m.createdAt) > Date.parse(wasSeen) && m.userId !== user)
        ?.id
    : null;
  const latestAuthor = topMessages.at(-1)?.userId;
  useEffect(() => {
    if (!away) markSeen(id, lastAt);
  }, [id, lastAt, markSeen, away]);
  useEffect(() => {
    if (sending || nearEnd.current || latestAuthor === user)
      end.current?.scrollIntoView({ block: "nearest" });
    else setNewBelow(true);
  }, [latestTopId, latestAuthor, user, mainWorking.length, sending]);
  const activeReplyCount = activeThreadId ? (repliesByThread.get(activeThreadId)?.length ?? 0) : 0;
  useEffect(() => {
    if (activeThreadId) threadEnd.current?.scrollIntoView({ block: "nearest" });
  }, [activeThreadId, activeReplyCount, threadWorking.length, sendingReply]);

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
      .filter((m) => !m.deletedAt && m.text.toLowerCase().includes(normalizedQuery))
      .slice()
      .reverse();
  }, [allMessages, normalizedQuery]);

  const jumpToMessage = (m: TeamMessage) => {
    setActiveThreadId(m.threadId);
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

  const name = roomName(room, view, user);

  const sendMessage = async (threadId: string | null) => {
    const busy = threadId ? threadPending : pending;
    // Dictation can supply its final words and submit before the next render.
    const submitted = threadId ? readReply() : readDraft();
    if (!submitted?.text.trim() || busy) return;
    const { text } = submitted;
    if (text.length > 4000) {
      setError("Shorten your message to 4,000 characters before sending.");
      return;
    }
    const botCount = addressedBots(text, room, view);
    const info = home.data;
    if (botCount && info && info.micros < info.turnReserve * botCount) {
      // The composer already shows the shortfall. Keyboard and dictation submits
      // recheck the latest text here, even before the next paint.
      void home.refresh();
      return;
    }
    const binding = botCount ? target : null;
    const ref = threadId ? threadRetry : retry;
    const key = JSON.stringify([text, binding, threadId]);
    if (key !== ref.current.key) ref.current = { key, id: crypto.randomUUID() };
    const setSending = threadId ? setThreadPending : setPending;
    setSending({ id: ref.current.id, draft: submitted, threadId });
    setError("");
    try {
      await api.sendTeamMessage(teamId, id, {
        id: ref.current.id,
        text,
        binding,
        ...(threadId ? { threadId } : {}),
      });
      if (threadId) clearReply(submitted);
      else clearDraft(submitted);
      ref.current.key = "";
      // A poll already in flight can predate this message.
      thread.resource.invalidate();
      if (bot) await thread.refresh();
      else void thread.refresh();
    } catch (e) {
      setError(describeAuthError(e));
      void thread.refresh();
    } finally {
      setSending(null);
      void data.refresh();
      void home.refresh();
    }
  };

  const updateMessage = async (command: MessageAction) => {
    setError("");
    try {
      await api.teamCommand(teamId, command);
      const entry = older?.find(({ page }) =>
        page.messages.some((m) => m.id === command.messageId),
      );
      if (entry) {
        const page = await api.teamRoom(teamId, id, entry.cursor);
        setArchive(
          (current) =>
            current && {
              ...current,
              older: current.older.map((item) =>
                item.cursor === entry.cursor ? { ...item, page } : item,
              ),
            },
        );
      }
      await thread.refresh();
      return true;
    } catch (err) {
      setError(describeAuthError(err));
      return false;
    }
  };
  const toggleReaction = (messageId: string, emoji: string) => {
    if (!user || pendingReactions.some((r) => r.emoji === emoji && r.messageId === messageId))
      return;
    const reaction = {
      messageId,
      emoji,
      active: !reactionsByMessage.get(messageId)?.get(emoji)?.includes(user),
    };
    setPendingReactions((prev) => [...prev, reaction]);
    void updateMessage({ kind: "react", roomId: id, ...reaction }).finally(() =>
      setPendingReactions((prev) => prev.filter((r) => r !== reaction)),
    );
  };
  const editLast = (messages: TeamMessage[]) => {
    const mine = messages.findLast((m) => user && m.userId === user && !m.botId && !m.deletedAt);
    if (mine) setEditing(mine.id);
  };
  const cardProps = {
    view,
    actions: history.actions,
    machine,
    workspace,
    connection: conn,
    onSettled: () => Promise.all([thread.refresh(), data.refresh()]),
  };

  const people = view.members.filter((m) => room.people.includes(m.id));
  const peer = people.find((p) => p.id !== user);
  const bots = view.bots.filter((b) => room.bots.includes(b.id));
  const activeParent = activeThreadId ? messageById.get(activeThreadId) : undefined;
  const activeReplies = activeThreadId ? (repliesByThread.get(activeThreadId) ?? []) : [];

  const updateBotModel = async (botId: string, model: string) => {
    await api.teamCommand(teamId, { kind: "configure_bot", botId, model });
    await data.refresh();
  };

  const renderWorking = (inThread: boolean) => {
    const turns = inThread ? threadWorking : mainWorking;
    const outgoing = inThread ? sendingReply : sending;
    return (
      <>
        {outgoing &&
          (bot ? (
            // Sending: your bubble. Its toolbar takes no room once it is sent, so nothing moves.
            <BubbleRow
              side="own"
              first
              last
              bubble={
                <OwnMessage tint={botColor} className={ownBubbleClass}>
                  <MentionText text={outgoing.draft.text} view={view} />
                </OwnMessage>
              }
            />
          ) : (
            <div className="mb-5 flex flex-col items-end">
              <div className={sendingClass}>
                <MentionText text={outgoing.draft.text} view={view} />
              </div>
              <div aria-hidden="true" className="mt-1 h-[28px]" />
            </div>
          ))}
        {turns.map((turn) => (
          <StreamingReply
            key={turn.id}
            team={teamId}
            room={id}
            turn={turn}
            view={view}
            direct={!!bot}
            resource={thread.resource}
            nearEnd={inThread ? nearThreadEnd : nearEnd}
            end={inThread ? threadEnd : end}
          />
        ))}
        {outgoing && <WorkingRow bot={bot} direct={!!bot} />}
      </>
    );
  };

  const renderMessage = (
    m: TeamMessage,
    previous: TeamMessage | undefined,
    options: { allowReply: boolean; next?: TeamMessage | undefined },
  ) => {
    const author = authorOf(view, m);
    const grouped = sameGroup(previous, m);
    const saved = history.savedIds.has(m.id);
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

    const mine = !!user && !m.botId && m.userId === user;
    const inThread = !options.allowReply;
    const currentDraft = inThread ? threadDraft : draft;
    const fillComposer = (text: string) => {
      setError("");
      if (inThread) setThreadDraft(text);
      else setDraft(text);
      requestAnimationFrame(() => (inThread ? threadComposer : composer).current?.focus());
    };
    const actions = !m.deletedAt && editing !== m.id && (
      <MessageActions
        message={m}
        roomId={id}
        saved={saved}
        mine={mine}
        agentChat={!!bot}
        askAgain={
          bot && mine && (options.allowReply || m.threadId)
            ? () => {
                if (currentDraft && currentDraft !== m.text) {
                  setError("Finish your current draft before asking again.");
                  return;
                }
                fillComposer(m.text);
              }
            : undefined
        }
        react={(emoji) => toggleReaction(m.id, emoji)}
        reply={options.allowReply ? () => setActiveThreadId(m.id) : undefined}
        edit={() => setEditing(m.id)}
        update={updateMessage}
        onError={setError}
        quote={(text) => {
          const quote =
            text
              .split("\n")
              .map((line) => "> " + line)
              .join("\n") + "\n";
          const next = quote + currentDraft;
          if (next.length > 4000) {
            setError("That quote would exceed 4,000 characters.");
            return;
          }
          fillComposer(next);
        }}
      />
    );
    const edited = m.editedAt && (
      <span
        title={new Date(m.editedAt).toLocaleString()}
        className="ml-ds-1 text-xs text-fg-secondary"
      >
        (edited)
      </span>
    );
    const repliesButton = replies.length > 0 && (
      <button
        type="button"
        data-team-thread-summary={m.id}
        onClick={() => setActiveThreadId(m.id)}
        className="group/thread mt-ds-1 inline-flex min-h-[28px] max-w-full items-center gap-ds-2 rounded-ds-md px-ds-2 text-xs transition-colors duration-(--ds-motion-duration-hover) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
      >
        {!bot && (
          <AvatarStack>
            {uniqueRepliers.slice(0, 4).map((r) => (
              <AuthorAvatar key={r.key} author={r.author} size={18} />
            ))}
          </AvatarStack>
        )}
        <span className="font-medium text-fg-primary group-hover/thread:underline">
          {replies.length} {replies.length === 1 ? "reply" : "replies"}
        </span>
        <span className="text-fg-secondary">
          Last reply {shortTime(replies.at(-1)?.createdAt ?? m.createdAt)}
        </span>
        <ChevronRight className="size-ds-icon-xs text-fg-secondary opacity-0 transition-opacity duration-(--ds-motion-duration-hover) group-hover/thread:opacity-100" />
      </button>
    );
    // A bot conversation is bubble chat (team/bot-bubbles.tsx); people and channels keep rows.
    if (bot) {
      const bubble = m.deletedAt ? (
        <p className="text-fg-secondary italic">Message deleted</p>
      ) : editing === m.id ? (
        <div className="w-full">
          <EditMessage
            message={m}
            save={(text) =>
              updateMessage({ kind: "edit_message", messageId: m.id, roomId: id, text })
            }
            close={() => setEditing(null)}
          />
        </div>
      ) : !m.text ? null : mine ? (
        <OwnMessage data-team-text="" tint={botColor} className={ownBubbleClass}>
          <MentionText text={m.text} view={view} />
          {edited}
        </OwnMessage>
      ) : (
        <BotBubble data-team-text="">
          {m.botId ? <BotAnswer>{m.text}</BotAnswer> : <MentionText text={m.text} view={view} />}
          {edited}
        </BotBubble>
      );
      return (
        <BubbleArticle
          key={m.id}
          data-team-message={m.id}
          className={cn(
            "selectable rounded-ds-sm transition-colors duration-(--ds-motion-duration-hover)",
            m.pinnedAt && "bg-fill-control",
            highlightedId === m.id && "bg-fill-active",
          )}
        >
          <BubbleRow
            side={mine ? "own" : "bot"}
            first={!grouped}
            last={!sameGroup(m, options.next)}
            avatar={<AuthorAvatar author={author} size={24} />}
            above={
              (m.pinnedAt || saved) && (
                <div className="mb-ds-1 flex items-center gap-ds-1 text-xs text-fg-secondary">
                  {m.pinnedAt && (
                    <>
                      <Pin size={12} />
                      Pinned
                    </>
                  )}
                  {saved && (
                    <>
                      <Bookmark className="fill-current" size={12} />
                      Saved
                    </>
                  )}
                </div>
              )
            }
            bubble={bubble}
            toolbar={actions}
            below={
              <>
                <MessageCards cards={cardsOf(m)} {...cardProps} />
                {m.followUpNeedsCredits && (
                  <p className="mt-ds-1 text-xs text-fg-secondary">
                    Only you can see this. The bot couldn’t follow up because you have insufficient
                    credits. Check Settings → Usage.
                  </p>
                )}
                <ReactionBar
                  entries={reactions}
                  user={user}
                  view={view}
                  onToggle={(emoji) => toggleReaction(m.id, emoji)}
                />
                {repliesButton}
              </>
            }
          />
        </BubbleArticle>
      );
    }
    return (
      <article
        key={m.id}
        data-team-message={m.id}
        className={cn(
          "selectable group/msg relative rounded-ds-sm transition-colors duration-(--ds-motion-duration-hover)",
          "grid grid-cols-[36px_minmax(0,1fr)_auto] items-start gap-x-ds-2 px-ds-3 hover:bg-fill-hover",
          grouped ? "py-px" : "mt-ds-3 py-ds-1",
          m.pinnedAt && "bg-fill-control",
          highlightedId === m.id && "bg-fill-active",
        )}
      >
        {(m.pinnedAt || saved) && (
          <div className="col-start-2 col-end-[-1] mb-0.5 flex items-center gap-ds-1 text-xs text-fg-secondary">
            {m.pinnedAt && (
              <>
                <Pin size={12} />
                Pinned
              </>
            )}
            {saved && (
              <>
                <Bookmark className="fill-current" size={12} />
                Saved
              </>
            )}
          </div>
        )}
        {actions}
        <div className="col-start-1 flex justify-center pt-0.5">
          {!grouped ? (
            <AuthorAvatar author={author} size={36} />
          ) : (
            <time className="block text-center text-xs text-fg-secondary opacity-0 group-hover/msg:opacity-100">
              {new Date(m.createdAt).toLocaleTimeString(undefined, {
                hour: "numeric",
                minute: "2-digit",
                hour12: false,
              })}
            </time>
          )}
        </div>
        <div className="min-w-0 flex-1">
          {!grouped && (
            <header className="flex min-w-0 items-baseline gap-ds-2 text-ui leading-[20px]">
              <span className="truncate font-bold">
                {author
                  ? author.kind === "bot"
                    ? "@" + author.name
                    : author.name
                  : "Former member"}
              </span>
              {author?.kind === "bot" && (
                <span className="rounded-ds-sm bg-fill-control px-ds-1 text-xs font-medium text-fg-secondary">
                  Bot
                </span>
              )}
              <time dateTime={m.createdAt} className="shrink-0 text-xs text-fg-secondary">
                {shortTime(m.createdAt)}
              </time>
            </header>
          )}
          {m.deletedAt ? (
            <p className="text-fg-secondary italic">Message deleted</p>
          ) : editing === m.id ? (
            <EditMessage
              message={m}
              save={(text) =>
                updateMessage({ kind: "edit_message", messageId: m.id, roomId: id, text })
              }
              close={() => setEditing(null)}
            />
          ) : (
            m.text && (
              <div
                data-team-text=""
                className="text-ui leading-[24px] break-words [&_pre]:mt-ds-1 [&_pre]:rounded-ds-sm [&_pre]:px-ds-2 [&_pre]:py-ds-2 [&_pre]:text-xs"
              >
                <MentionText text={m.text} view={view} />
                {edited}
              </div>
            )
          )}
          <MessageCards cards={cardsOf(m)} {...cardProps} />
          {m.followUpNeedsCredits && (
            <p className="mt-ds-1 text-xs text-fg-secondary">
              Only you can see this. The bot couldn’t follow up because you have insufficient
              credits. Check Settings → Usage.
            </p>
          )}
          <ReactionBar
            entries={reactions}
            user={user}
            view={view}
            onToggle={(emoji) => toggleReaction(m.id, emoji)}
          />
          {repliesButton}
        </div>
      </article>
    );
  };

  const header = (
    <TeamHeader
      icon={
        room.kind === "channel" ? (
          room.visibility === "private" ? (
            <Lock className="size-ds-icon-sm shrink-0 text-fg-secondary" />
          ) : (
            <Hash className="size-ds-icon-sm shrink-0 text-fg-secondary" />
          )
        ) : bot ? undefined : (
          <PersonAvatar id={peer?.id ?? id} name={name} image={peer?.image} size={20} />
        )
      }
      title={name}
      // A bot's conversation names it under its avatar (the Agent header), not in this row.
      titleHidden={!!bot}
      // A bot's avatar shares the row's band, and the conversation scrolls under both.
      overlay={!!bot}
      detail={bot ? "Concors Managed" : undefined}
    >
      {room.kind === "channel" && notif === "muted" && (
        <BellOff
          className="size-ds-icon-xs shrink-0 text-fg-secondary"
          aria-label="Notifications muted"
        />
      )}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={starred.includes(id) ? "Unstar conversation" : "Star conversation"}
        title={starred.includes(id) ? "Unstar conversation" : "Star conversation"}
        aria-pressed={starred.includes(id)}
        onClick={() => toggleStar(id)}
      >
        <Star
          className={starred.includes(id) ? "fill-current text-fg-primary" : "text-fg-secondary"}
        />
      </Button>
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
        <Search className="size-ds-icon-sm" />
      </Button>
      {bot ? (
        <BotSettings
          key={id}
          teamId={teamId}
          room={id}
          bot={bot}
          view={view}
          working={mainWorking.length > 0}
          onCustomize={() => setCustomizingBot(true)}
          onModel={(model) => updateBotModel(bot.id, model)}
        />
      ) : (
        <>
          {room.kind === "channel" ? (
            <>
              <Button
                variant="ghost"
                size="md"
                aria-label="Members"
                onClick={() => setChannelSettings("members")}
              >
                <AvatarStack>
                  {people.slice(0, 4).map((p) => (
                    <PersonAvatar key={p.id} id={p.id} name={p.name} image={p.image} size={20} />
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
                <UserPlus className="size-ds-icon-sm" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Channel settings"
                title="Channel settings"
                onClick={() => setChannelSettings("about")}
              >
                <Settings className="size-ds-icon-sm" />
              </Button>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="md" aria-label="Members">
                  <AvatarStack>
                    {people.slice(0, 4).map((p) => (
                      <PersonAvatar key={p.id} id={p.id} name={p.name} image={p.image} size={20} />
                    ))}
                  </AvatarStack>
                  <span className="tabular-nums">{people.length}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel>In this conversation</DropdownMenuLabel>
                {people.map((p) => (
                  <DropdownMenuItem key={p.id}>
                    <PersonAvatar id={p.id} name={p.name} image={p.image} size={20} />
                    {p.name}
                    {p.id === user && <span className="text-fg-secondary">(you)</span>}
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
    <section data-team-conversation="" className="relative isolate flex h-full min-h-0">
      <div className={cn("flex min-w-0 flex-1 flex-col", activeParent && "max-sm:invisible")}>
        {header}
        {searchOpen && (
          <div className={cn("px-ds-gutter py-ds-2", bot && "mt-ds-header")} data-team-search="">
            <div className="w-full">
              <div className="flex items-center gap-2">
                <Search className="size-ds-icon-xs shrink-0 text-fg-secondary" />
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
                  className="h-8 text-ui"
                />
                {normalizedQuery && (
                  <span className="shrink-0 text-xs text-fg-secondary tabular-nums">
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
                  <X className="size-ds-icon-xs" />
                </Button>
              </div>
              {normalizedQuery && (
                <div className="mt-ds-2 max-h-52 overflow-y-auto rounded-ds-lg bg-surface-raised p-ds-1">
                  {searchMatches.length > 0 ? (
                    searchMatches.map((m) => {
                      const author = authorOf(view, m);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => jumpToMessage(m)}
                          className="flex w-full items-start gap-ds-2 rounded-ds-sm px-ds-2 py-ds-2 text-left transition-colors duration-(--ds-motion-duration-hover) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
                        >
                          <AuthorAvatar author={author} size={20} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-ds-2 text-xs">
                              <span className="min-w-0 truncate font-medium">
                                {author
                                  ? author.kind === "bot"
                                    ? "@" + author.name
                                    : author.name
                                  : "Former member"}
                              </span>
                              {m.threadId && (
                                <span className="rounded-ds-sm bg-fill-control px-ds-1 text-xs text-fg-secondary">
                                  in thread
                                </span>
                              )}
                              <span className="text-fg-secondary">{shortTime(m.createdAt)}</span>
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-xs text-fg-secondary">
                              {m.text}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    <p className="px-ds-2 py-ds-2 text-xs text-fg-secondary">
                      No matching messages.
                    </p>
                  )}
                  {before && (
                    <Button
                      size="md"
                      variant="ghost"
                      onClick={() => void loadEarlier()}
                      disabled={loadingHistory}
                    >
                      Search earlier messages
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="relative flex min-h-0 flex-1 flex-col">
          {bot && (
            // Floats over the top of the log like an identity, as the Supervisor's page keeps its
            // avatar and name; messages scroll under it through the edge blur.
            <FloatingAgentHeader band={!searchOpen}>
              <AgentHeader
                name={name}
                avatar={
                  // The owner customizes the character from it while the conversation is empty, as
                  // before.
                  bot.owner === user && thread.data && !topMessages.length && !sending ? (
                    <button
                      type="button"
                      aria-label={`Customize @${bot.name} character`}
                      onClick={() => setCustomizingBot(true)}
                      className="-m-ds-1 rounded-ds-lg p-ds-1 transition-transform duration-(--ds-motion-duration-hover) ease-ds-standard outline-none hover:scale-105 focus-visible:ring-1 focus-visible:ring-focus motion-reduce:hover:scale-100"
                    >
                      <BotAvatar name={bot.name} appearance={bot.appearance} size={56} animate />
                    </button>
                  ) : (
                    <BotAvatar name={bot.name} appearance={bot.appearance} size={56} animate />
                  )
                }
              />
            </FloatingAgentHeader>
          )}
          {/* The log's edges blur progressively as messages scroll under them. */}
          <ScrollEdgeBlur scroller={log} />
          <div
            ref={log}
            role="log"
            aria-label="Conversation"
            data-agent-log={bot ? "" : undefined}
            // One column for every conversation (a bot, a person or a channel): the reading width,
            // centred inside the page gutters.
            className="ds-edge-fade min-h-0 flex-1 overflow-y-auto px-ds-gutter"
            onScroll={(e) => {
              const log = e.currentTarget;
              nearEnd.current = log.scrollHeight - log.scrollTop - log.clientHeight < 56;
              setAway(!nearEnd.current);
              if (nearEnd.current) setNewBelow(false);
            }}
          >
            {before && (
              <div className="flex justify-center py-2">
                <Button
                  size="md"
                  variant="ghost"
                  disabled={loadingHistory}
                  onClick={() => void loadEarlier()}
                >
                  {loadingHistory ? "Loading…" : "Load earlier messages"}
                </Button>
              </div>
            )}
            <div
              className={cn(
                "mx-auto w-full max-w-ds-reading",
                // Under the floating Agent header, whose own 32 leads to the first message.
                bot ? "pt-(--agent-header-height) pb-ds-group" : "py-ds-group",
              )}
            >
              {bot && !thread.data && !thread.error && !sending && (
                <div role="status" className="space-y-6 py-3 motion-safe:animate-pulse">
                  <span className="sr-only">Loading conversation</span>
                  <div className="ml-auto h-10 w-2/5 rounded-full bg-muted" />
                  <div className="h-3 w-3/4 rounded-full bg-muted" />
                  <div className="h-3 w-1/2 rounded-full bg-muted" />
                </div>
              )}
              {bot && thread.data && !topMessages.length && !sending && (
                // The avatar and name are in the Agent header above.
                <div className="flex flex-col items-center gap-2 pb-6 text-center">
                  {bot.role && (
                    <div className="max-w-md text-ui font-medium wrap-anywhere">{bot.role}</div>
                  )}
                  <p className="max-w-md text-ui wrap-anywhere whitespace-pre-wrap text-fg-secondary">
                    {bot.instructions}
                  </p>
                  {!draft && (
                    <div
                      aria-label="Suggested messages"
                      role="group"
                      className="mt-3 flex max-w-md flex-wrap justify-center gap-2"
                    >
                      {[
                        "What’s in review?",
                        place.solo
                          ? "Summarize my latest notes"
                          : "Summarize the latest team notes",
                        "Help me plan my next task",
                      ].map((prompt) => (
                        <Button
                          type="button"
                          variant="outline"
                          size="md"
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
                  <p className="text-ui text-fg-secondary">
                    {room.kind === "channel"
                      ? "This is the start of #" +
                        name +
                        (place.solo
                          ? ". Type @ to mention your bots."
                          : ". Type @ to mention teammates or bots.")
                      : "This is the start of your conversation with " + name + "."}
                  </p>
                  {room.kind === "channel" && room.description && (
                    <p className="mx-auto mt-ds-2 max-w-md text-xs text-fg-secondary">
                      {room.description}
                    </p>
                  )}
                </div>
              )}
              {topMessages.map((m, i) => {
                const previous = topMessages[i - 1];
                const date = day(m.createdAt);
                return (
                  <Fragment key={m.id}>
                    {bot
                      ? // Bubble chat: a time divider where a new stretch starts, no day pill.
                        startsStretch(previous?.createdAt, m.createdAt) && (
                          <TimeDivider at={m.createdAt} first={!previous} />
                        )
                      : (!previous || day(previous.createdAt) !== date) && (
                          <div className="my-3 flex items-center">
                            <span className="h-px flex-1 bg-border" />
                            <span className="rounded-ds-pill bg-fill-control px-ds-3 py-ds-1 text-xs font-medium">
                              {date}
                            </span>
                            <span className="h-px flex-1 bg-border" />
                          </div>
                        )}
                    {firstNew === m.id && (
                      <div className="mt-ds-2 flex items-center gap-ds-2 text-xs font-medium text-fg-primary">
                        <span className="h-px flex-1 bg-current" />
                        New
                      </div>
                    )}
                    {renderMessage(m, firstNew === m.id ? undefined : previous, {
                      allowReply: true,
                      next: firstNew === topMessages[i + 1]?.id ? undefined : topMessages[i + 1],
                    })}
                  </Fragment>
                );
              })}
              {renderWorking(false)}
              <div ref={end} />
            </div>
          </div>
          {away && (
            <Button
              variant={newBelow ? "default" : "outline"}
              size="md"
              className="absolute right-5 bottom-3 z-10 shadow-(--ds-shadow-floating)"
              onClick={() => end.current?.scrollIntoView({ block: "nearest" })}
            >
              <ArrowDown />
              {newBelow ? "New messages" : "Jump to latest"}
            </Button>
          )}
        </div>
        <div className="w-full px-ds-gutter pb-ds-group">
          <div className="mx-auto w-full max-w-ds-reading">
            {!!(error || thread.error) && (
              <p role="alert" className="mb-ds-2 text-xs text-status-danger">
                {error || describeAuthError(thread.error)}
              </p>
            )}
            {!bot && (
              <TypingIndicator
                typing={thread.data?.typing}
                members={view.members}
                user={user}
                threadId={null}
              />
            )}
            <TeamComposer
              teamId={teamId}
              threadId={null}
              input={composer}
              mode={bot ? "agent" : "slack"}
              room={room}
              view={view}
              user={user}
              model={bot && bot.owner === user ? bot.model : undefined}
              onModel={
                bot && bot.owner === user ? (next) => updateBotModel(bot.id, next) : undefined
              }
              onEditLast={() => editLast(topMessages)}
              draft={draft}
              onDraft={setDraft}
              pending={!!pending}
              onSend={() => void sendMessage(null)}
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
      </div>

      {activeParent && (
        <aside
          aria-label="Thread"
          data-team-thread-panel=""
          className="flex w-full max-w-md shrink-0 flex-col border-l bg-surface max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-(--ds-shadow-floating) max-sm:max-w-none max-sm:border-l-0 lg:w-[400px]"
        >
          <header className="flex h-ds-header shrink-0 items-center gap-2 border-b px-4">
            <h3 className="text-ui font-medium">Thread</h3>
            <span className="truncate text-xs text-fg-secondary">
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
          <div
            className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
            onScroll={(event) => {
              const list = event.currentTarget;
              nearThreadEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < 56;
            }}
          >
            {renderMessage(activeParent, undefined, { allowReply: false })}
            <div className="my-3 flex items-center gap-3 px-2">
              <span className="text-xs font-medium text-fg-secondary">
                {activeReplies.length} {activeReplies.length === 1 ? "reply" : "replies"}
              </span>
              <span className="h-px flex-1 bg-border/70" />
            </div>
            {activeReplies.map((r, i) =>
              renderMessage(r, activeReplies[i - 1], {
                allowReply: false,
                next: activeReplies[i + 1],
              }),
            )}
            {renderWorking(true)}
            <div ref={threadEnd} />
          </div>
          <div className="border-t px-3 py-3">
            {!bot && (
              <TypingIndicator
                typing={thread.data?.typing}
                members={view.members}
                user={user}
                threadId={activeParent.id}
              />
            )}
            <TeamComposer
              teamId={teamId}
              threadId={activeParent.id}
              key={activeParent.id}
              input={threadComposer}
              mode={bot ? "agent" : "slack"}
              compact
              room={room}
              view={view}
              user={user}
              onEditLast={() => editLast(activeReplies)}
              draft={threadDraft}
              onDraft={setThreadDraft}
              pending={!!threadPending}
              onSend={() => void sendMessage(activeParent.id)}
              placeholder="Reply…"
            />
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

/**
 * The Agent header floating over the log's top. Its avatar's top sits 12 below the panel's top, in
 * the band of the 48px header row, when the avatar and its name clear the row's title side and its
 * actions by 8; otherwise (a narrow column) it sits 12 under the row. It tells its parent how much
 * room to leave (--agent-header-height, the log's top padding) and how far the top edge blur
 * reaches (the header and 32 more), so messages scroll under the avatar and the pill. Only the
 * avatar and the pills take the pointer. `band` is false while something (search) sits between the
 * row and the log: then it is simply 12 below the log's top.
 */
function FloatingAgentHeader({ band, children }: { band: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = root.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const row = band
      ? parent
          .closest("[data-team-conversation]")
          ?.querySelector<HTMLElement>(":scope > div > header")
      : null;
    const fits = () => {
      if (!row) return true;
      const parts = [...element.querySelectorAll<HTMLElement>("[data-agent-header] > *")].map(
        (part) => part.getBoundingClientRect(),
      );
      if (!parts.length) return true;
      const left = Math.min(...parts.map((part) => part.left));
      const right = Math.max(...parts.map((part) => part.right));
      const actions = row.querySelector<HTMLElement>(':scope > [data-tauri-drag-region="false"]');
      const end = actions?.getBoundingClientRect().left ?? row.getBoundingClientRect().right;
      // Where the row's own content (the title side: leading controls and the detail) ends.
      let start = row.getBoundingClientRect().left;
      for (const child of row.children) {
        if (child === actions) break;
        if (!(child instanceof HTMLElement) || getComputedStyle(child).position === "absolute")
          continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        const text = range.getBoundingClientRect();
        const box = child.getBoundingClientRect();
        if (text.width > 0) start = Math.max(start, Math.min(text.right, box.right));
      }
      const room = 8;
      return left >= start + room && right <= end - room;
    };
    const measure = () => {
      const below = !fits();
      if (below) element.dataset.belowRow = "";
      else delete element.dataset.belowRow;
      element.style.top = below ? "calc(var(--spacing-ds-header) + 12px)" : "12px";
      const bottom = element.getBoundingClientRect().bottom - parent.getBoundingClientRect().top;
      parent.style.setProperty("--agent-header-height", `${bottom}px`);
      parent.style.setProperty("--edge-blur-top", `calc(${bottom}px + var(--ds-size-edge-blur))`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(parent);
    if (row) observer.observe(row);
    return () => {
      observer.disconnect();
      parent.style.removeProperty("--agent-header-height");
      parent.style.removeProperty("--edge-blur-top");
    };
  }, [band]);
  return (
    <div
      ref={root}
      data-floating-agent-header=""
      className="pointer-events-none absolute inset-x-0 top-ds-3 z-40 px-ds-gutter [&_[data-agent-header]>*]:pointer-events-auto"
    >
      {children}
    </div>
  );
}
