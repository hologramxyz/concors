import { joinable } from "./addable-bots";
import { ThreadPanel } from "./thread-panel";
import { HostJobsContext } from "./host-jobs";
import { MessageJobs, SharePaused, ThreadJobs } from "./thread-jobs";
import { BotTask, BotTaskSkeleton, type TaskScope } from "./bot-task";
import { taskChat } from "./task-chat";
import { taskEnded, taskLive, threadTask, typedQuestion } from "./task-look";
import { BotGreeting } from "./bot-greeting";
import { BotStartersCard } from "./bot-starters-card";
import { replyParts } from "./reply-parts";
import { takeKickoff } from "./greeting-memory";
import {
  type ReactNode,
  Fragment,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { JumpToLatest } from "@/components/ui/jump-to-latest";
import { EmptyState } from "@/components/ui/empty-state";
import { EditMessage, MessageActions, type MessageAction } from "./message-actions";
import type { TeamRoomView, TeamMessage, TeamTask, TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import {
  ArrowLeft,
  Star,
  Bookmark,
  Pin,
  BellOff,
  ChevronRight,
  Hash,
  Lock,
  MessageSquare,
  Search,
  Settings,
  UserPlus,
  X,
} from "lucide-react";
import { cn } from "cn";
import { AgentMarkdown } from "@/agents/markdown";
import { CompactLayoutContext } from "@/components/compact-layout";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { AgentHeader } from "@/components/ui/agent-header";
import { FloatingAgentHeader } from "@/components/ui/floating-agent-header";
import { Badge } from "@/components/ui/badge";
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
import { ExternalSettings, ExternalStatus } from "./external-chat";
import { canSubmit, externalWaiting } from "./external-provider";
import { BotSettings } from "./bot-settings";
import { MessageCards } from "./cards";
import { ChannelSettingsDialog } from "./channel-settings";
import { canStreamReplies, StreamingReply, WorkingRow } from "./streaming-reply";
import { TYPING_LINE, TypingIndicator } from "./typing-indicator";
import { addressedBots } from "./credits";
import { namesSomeone } from "./names-someone";
import { useFleet } from "@/machines/fleet-context";
import { EditBotButton, ManagedBotRename } from "./rename-bot";
import { BotAvatarButton } from "./bot-customize";
import { TeamComposer } from "./composer";

import type { useConversation } from "@/agents/conversation";
import { useOlderResults, useRoomPaging } from "./room-paging";
import { displacedPage, type HistoryPage } from "./history";
import { needsConfirmation, runOnce, runsHere } from "./actions";
import { AuthorAvatar, MentionText, MessageAuthor, TeamHeader } from "./parts";
import { ChannelName } from "./channel-name";
import { channelLabel } from "./channel-label";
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
import { EdgeFade } from "@/components/ui/edge-fade";
import { PaneHeaderButton } from "@/components/ui/pane-header";
import { SidePanelClose, SidePanelPresence, SidePanelTitle } from "@/components/ui/side-panel";
import { OwnMessage } from "@/components/ui/own-message";
import { duration } from "@/lib/motion";
import { useArrivals } from "./arrivals";
import { THINKING_ALOUD, useSteadyFace, type WorkingFace } from "./working-face";
import { workingLabel } from "./working-label";
import type { CharacterState } from "@concors/supervisor-character";
import { useAvatarKeeper } from "./avatar-keeper";
import {
  BotBubble,
  BubbleParts,
  BubbleArticle,
  BubbleLive,
  BubbleRow,
  WrittenBubble,
  TimeDivider,
} from "./bot-bubbles";
import { startsStretch } from "./bubble-time";
import { float, holdWayBack, useCanFloat } from "./bot-float";
import { showEnd } from "./show-end";
import { ChatSizeButton } from "./chat-size-button";
import { ownBubbleClass } from "./bubble-classes";
import { atEnd, followEnd, gliding, observeFoot } from "./glide-end";
import { useBotColor } from "./bot-color";
import { useSharing } from "./sharing";
import { channelChoices } from "./share-choices";
import { ShareCard } from "./share-controls";
import type { ShareChoice } from "./share-types";
import { SharedChatPanel } from "./shared-chat-panel";
import { ChannelDiscovery } from "./channel-discovery";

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
  /** When it was sent, for the time divider it starts while it sends. */
  at: string;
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
              "inline-flex h-6 items-center gap-ds-1 rounded-ds-pill px-ds-2 text-xs transition-colors duration-(--ds-motion-duration-fast) outline-none focus-visible:ring-1 focus-visible:ring-focus",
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

/** Machine chats share the DM renderer, but keep history, approvals and writes on the daemon. */
export interface MachineChat {
  attachments: (id: string) => ReactNode;
  data: TeamRoomView | null;
  working: boolean;
  /**
   * What the running turn is doing, from its own status (working-face.ts): the face, loader and
   * words of its working row. Set while it works or waits for you.
   */
  face?: WorkingFace | undefined;
  /** The id of the reply the running turn is writing now (machine-history.ts: writingReply). */
  writing?: string | undefined;
  revision: number;
  disabled: boolean;
  rename: ReactNode;
  settings: ReactNode;
  /** Opens `settings`, for whoever may change them: the large avatar's press. */
  edit?: (() => void) | undefined;
  model: ReactNode;
  feedback: ReactNode;
  stop: (() => void) | undefined;
  prepare: (
    text: string,
    alternate: boolean,
  ) => {
    key: string;
    send: (id: string) => Promise<void>;
    /** The id the message sent as `id` is stored under. */
    stored: (id: string) => string;
  };
  history: ReturnType<typeof useConversation>;
}

export function TeamConversation({
  local,
  docked = false,
  id,
  teamId,
  view,
  machine,
  workspace,
}: {
  local?: MachineChat;
  id: string;
  docked?: boolean;
  teamId: string;
  view: TeamView;
  machine: string;
  workspace: WorkspaceSnapshot | null;
}) {
  const { user: signedIn, data, home, markSeen, seen, starred, toggleStar, place } = useTeam();
  const fleet = useFleet();
  const user = local ? (signedIn ?? "local") : signedIn;
  const onMachine = !!local;
  const compact = useContext(CompactLayoutContext);
  const room = view.rooms.find((r) => r.id === id);
  const hostJobs = useContext(HostJobsContext);
  const pilot = useSharing();
  const sharing =
    !local &&
    !docked &&
    pilot?.teamId === teamId &&
    pilot.user === user &&
    // A chat given to a person or a bot lives in the private conversation with them.
    (room?.kind === "channel"
      ? pilot.channels.some((c) => c.id === id)
      : room?.kind === "dm" && pilot.shares.some((s) => s.roomId === id))
      ? pilot
      : null;
  const [tab, setTab] = useState("Messages");
  const [selected, setSelected] = useState<ShareChoice>();
  const [publishing, setPublishing] = useState(false);
  const roomShares = sharing?.shares.filter((s) => s.roomId === id) ?? [];
  const activeShare = roomShares.find((s) => s.id === sharing?.selectedId && !s.revoked);
  const shareCards = new Map(roomShares.map((s) => [s.messageId, s]));
  const attachment =
    sharing && room?.kind === "channel"
      ? { chats: channelChoices(sharing, id), selected, choose: setSelected }
      : undefined;
  const bot = room?.kind === "dm" ? view.bots.find((b) => room.bots.includes(b.id)) : undefined;
  /** A bot conversation: bubbles, followed at its foot (glide-end.ts). */
  const bubbleChat = !!bot;
  // Your messages to a bot sit in its colour (the colour of its avatar).
  const botColor = useBotColor(bot?.name, bot?.appearance);
  const remote = useApiResource("team-room:" + teamId + ":" + id, () => api.teamRoom(teamId, id), {
    enabled: !onMachine,
  });
  const thread = local ? { ...remote, data: local.data } : remote;
  const external = bot?.externalProvider;
  // A teammate a connected bot is shared with reads about its owner's account, not their own.
  const lender =
    external && bot.owner !== user
      ? (view.members.find((m) => m.id === bot.owner)?.name ?? "a teammate")
      : undefined;
  const externalBlocked = !!external && !canSubmit(remote.data?.external);
  const { resource: remoteResource, refresh: refreshRemote } = remote;
  // Stable, because reply setup polls with it while it waits for the bot.
  const refreshExternal = useCallback(async () => {
    remoteResource.invalidate();
    await refreshRemote();
  }, [remoteResource, refreshRemote]);
  const conn = useContext(TerminalConnectionContext);
  const target = useContext(TeamBindingContext);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null),
    [pending, setPending] = useState<Sending | null>(null),
    [threadPending, setThreadPending] = useState<Sending | null>(null),
    [error, setError] = useState(""),
    // A failed reply is reported beside the box it was typed in, not under the channel's.
    [threadError, setThreadError] = useState<{ threadId: string; text: string } | null>(null),
    [customizingBot, setCustomizingBot] = useState(false),
    [botSettingsOpen, setBotSettingsOpen] = useState(false),
    [replyTask, setReplyTask] = useState<string>(),
    [settingsFor, setSettingsFor] = useState<string>(),
    [channelSettings, setChannelSettings] = useState<"about" | "members" | "add" | null>(null),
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
  useLayoutEffect(() => {
    if (activeThreadId && !compact) threadComposer.current?.focus({ preventScroll: true });
  }, [activeThreadId, compact]);
  const searchInput = useRef<HTMLInputElement>(null);
  const [wasSeen] = useState(() => seen[id]);
  const [away, setAway] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  // The thread that is scrolled up from its end.
  const [awayInThread, setAwayInThread] = useState<string | null>(null);
  const nearEnd = useRef(true);
  /** Where the log was scrolled to when it last said so. */
  const scrolledTo = useRef(0);
  const nearThreadEnd = useRef(true);
  const end = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  // Existing history is already there when a bot opens. Show the latest
  // message before paint so a glide cannot pull an older one out from under
  // the pointer. Messages arriving after that still glide into view.
  const historyReady = bubbleChat && !!thread.data;
  useLayoutEffect(() => {
    const list = log.current;
    if (list && historyReady && nearEnd.current) list.scrollTop = list.scrollHeight;
  }, [historyReady, teamId, id]);
  // A bot conversation read at its foot stays there while what is at the foot grows: a streaming
  // bubble's growth on every frame, before it is painted, and a row that arrives (your message, a
  // reply) by gliding up with its entrance (glide-end.ts). Its bottom follows the composer too:
  // when a longer draft makes the composer taller, the log is shorter by as much, and it keeps its
  // last line in view in the same frame rather than leaving it under the composer.
  const followFoot = useCallback(
    (column: HTMLDivElement) => observeFoot(column, () => nearEnd.current),
    [nearEnd],
  );
  // A bot reply's avatar, kept from the row that streams it to the row that stores it.
  const keeper = useAvatarKeeper();
  // What a personal bot's working row shows: its turn's face, without "Thinking" flashing between
  // two tools.
  const steadyFace = useSteadyFace(local?.face);
  // The replies whose first words have arrived while this conversation is open: their bot is
  // pleased once, at those words (`success`, which settles to idle by itself).
  const [talking, setTalking] = useState<ReadonlySet<string>>(() => new Set());
  const startedTalking = useCallback(
    (prompt: string) =>
      setTalking((known) => (known.has(prompt) ? known : new Set(known).add(prompt))),
    [],
  );
  // Which messages fade and rise in as they arrive (team/arrivals.ts).
  const arrivals = useArrivals(teamId + ":" + id, !!thread.data);
  arrivals.follow(!local?.history.hasNewer);
  // The width the log was last seen at: a scroll at another one is it wrapping, not the person.
  const wrapped = useRef<number | null>(null);
  // A column that narrows wraps its messages again: it stays at its end while it does.
  useLayoutEffect(() => {
    const list = log.current;
    if (!list || docked || bot) return;
    wrapped.current = list.clientWidth;
    const resized = new ResizeObserver(() => {
      if (list.clientWidth === wrapped.current) return;
      wrapped.current = list.clientWidth;
      if (nearEnd.current) list.scrollTop = list.scrollHeight;
    });
    resized.observe(list);
    return () => {
      resized.disconnect();
      wrapped.current = null;
    };
  }, [docked, bot, id]);
  const threadEnd = useRef<HTMLDivElement>(null);
  const threadLog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveThreadId(null);
    setTab("Messages");
    setSelected(undefined);
    setEditing(null);
    setArchive(null);
    setHistoryError("");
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
    if (onMachine) return;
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
  }, [thread.resource, pollingReply, onMachine]);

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
  const [historyError, setHistoryError] = useState("");
  const machineHistory = local?.history;
  const before = older?.length ? older.at(-1)?.page.before : thread.data?.before;
  const loadEarlier = async () => {
    if (!before || loadingHistory || !thread.data) return;
    if (!archive) setArchive({ live: thread.data, older: [] });
    setLoadingHistory(true);
    setHistoryError("");
    try {
      const page = await api.teamRoom(teamId, id, before);
      setArchive(
        (current) => current && { ...current, older: [...current.older, { cursor: before, page }] },
      );
    } catch (e) {
      setHistoryError(describeAuthError(e));
    } finally {
      setLoadingHistory(false);
    }
  };
  const hasEarlier = !!before || !!machineHistory?.hasEarlier;
  const hasNewer = !!machineHistory?.hasNewer;
  const paging = useRoomPaging({
    log,
    nearEnd,
    scrolledTo,
    machine: machineHistory,
    earlier: hasEarlier ? loadEarlier : undefined,
    loading: loadingHistory || !!machineHistory?.loading,
    failed: !!historyError || !!machineHistory?.error,
    cursor: machineHistory?.items[0]?.id ?? before ?? undefined,
    room: id,
    active: tab === "Messages",
  });
  const restored = paging.restored;
  useLayoutEffect(() => {
    machineHistory?.history.setFollowing(nearEnd.current && !hasNewer);
  }, [machineHistory, hasNewer, away]);
  const moreResults = before && !historyError && !loadingHistory ? loadEarlier : undefined;
  const searchPaging = useOlderResults(moreResults);
  const resultsFooter =
    before &&
    (historyError ? (
      <Button size="sm" variant="ghost" onClick={() => void loadEarlier()}>
        Retry loading messages
      </Button>
    ) : (
      <p role="status" className="py-ds-2 text-center text-xs text-fg-secondary">
        {loadingHistory ? "Loading earlier messages…" : "Scroll down to check older messages"}
      </p>
    ));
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
      messages: onMachine
        ? [...messages.values()]
        : [...messages.values()].sort(
            (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id),
          ),
      savedIds,
      reactions,
      // The live page says how a task is now. An older page has it as it was when it loaded.
      tasks: new Map<string, TeamTask>(
        [...pages].reverse().flatMap((p) => (p.tasks ?? []).map((t) => [t.messageId, t] as const)),
      ),
      actions: [
        ...new Map(
          [...pages].reverse().flatMap((p) => p.actions.map((a) => [a.id, a] as const)),
        ).values(),
      ],
    };
  }, [older, thread.data, onMachine]);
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
  const { tasks } = history;
  const cardsOf = (m: TeamMessage) =>
    m.cards.filter(
      (c) =>
        c.kind !== "action" ||
        (actionHome.get(c.id) === m.id && !tasks.get(m.id)?.actions.includes(c.id)),
    );

  // A bot made a moment ago speaks first: its first turn starts once its new DM has loaded.
  const loaded = !!thread.data;
  const threadResource = thread.resource;
  useEffect(() => {
    if (!bot || bot.externalProvider || !loaded || !takeKickoff(id)) return;
    void api
      .kickoffTeamBot(teamId, id, target)
      .then(({ turn }) => {
        if (turn) return threadResource.load(0, true);
      })
      // An older server has no first turn; the greeting stands on its own.
      .catch(() => undefined);
  }, [bot, loaded, id, teamId, target, threadResource]);
  const workingTurns = (thread.data?.turns ?? []).filter((t) => t.status === "reserved");
  // A task's own message says what its bot is doing, so its turn has no row of its own.
  const onTask = new Set([...tasks.values()].map((task) => task.turnId));
  const mainWorking = workingTurns.filter(
    (t) => !messageById.get(t.messageId)?.threadId && !onTask.has(t.id),
  );
  const threadWorking = activeThreadId
    ? workingTurns.filter(
        (t) => messageById.get(t.messageId)?.threadId === activeThreadId && !tasks.has(t.messageId),
      )
    : [];

  // Keep one indicator from submission through the first poll, even if a poll beats the POST.
  const sending = bot && pending && !messageById.has(pending.id) ? pending : null;
  // A connected bot's waiting row changes its words once the answer is slow (externalWaiting), so
  // its chat is drawn again as time passes.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!external) return;
    const interval = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(interval);
  }, [external]);
  const sendingReply =
    bot &&
    threadPending &&
    threadPending.threadId === activeThreadId &&
    !messageById.has(threadPending.id)
      ? threadPending
      : null;

  // A message typed under a bot's task is never an answer to its request (see JobRequests).
  const lastOwnAt = topMessages.findLast((m) => !m.botId && m.userId === signedIn)?.createdAt;
  // A bot's task sits under the exchange that asked for it: after the bot's replies to that
  // message, before the person's next one.
  const jobAnchors = useMemo(() => {
    const anchors = new Map<string, string[]>();
    let asked: string[] = [];
    topMessages.forEach((m, i) => {
      if (!m.botId && !m.deletedAt) asked.push(m.id);
      const next = topMessages[i + 1];
      if (!next || !next.botId) {
        if (asked.length) anchors.set(m.id, asked);
        asked = [];
      }
    });
    return anchors;
  }, [topMessages]);
  const latestTopId = topMessages.at(-1)?.id;
  const firstNew =
    !bot && wasSeen
      ? topMessages.find((m) => Date.parse(m.createdAt) > Date.parse(wasSeen) && m.userId !== user)
          ?.id
      : null;
  const latestAuthor = topMessages.at(-1)?.userId;
  useEffect(() => {
    if (!onMachine && !away) markSeen(id, lastAt);
  }, [id, lastAt, markSeen, away, onMachine]);
  useEffect(() => {
    if (restored.current || hasNewer) return;
    if (sending || nearEnd.current || latestAuthor === user) {
      if (bubbleChat && log.current) followEnd(log.current);
      else showEnd(end.current);
    } else setNewBelow(true);
  }, [
    latestTopId,
    latestAuthor,
    user,
    mainWorking.length,
    sending,
    local?.revision,
    bubbleChat,
    restored,
    hasNewer,
  ]);
  const activeReplyCount = activeThreadId ? (repliesByThread.get(activeThreadId)?.length ?? 0) : 0;
  useEffect(() => {
    if (activeThreadId) showEnd(threadEnd.current);
  }, [activeThreadId, activeReplyCount, threadWorking.length, sendingReply]);

  const roomActions = thread.data?.actions;
  const roomResource = remote.resource;
  useEffect(() => {
    for (const action of roomActions ?? [])
      if (!needsConfirmation(action) && runsHere(action, machine, workspace, conn))
        runOnce(action, machine, conn, () => roomResource.load(0, true));
  }, [roomActions, conn, machine, workspace, roomResource]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!normalizedQuery) return [];
    return allMessages
      .filter((m) => !m.deletedAt && m.text.toLowerCase().includes(normalizedQuery))
      .slice()
      .reverse();
  }, [allMessages, normalizedQuery]);

  const openThread = (threadId: string | null) => {
    if (activeShare) sharing?.select(null);
    setTab("Messages");
    setReplyTask(undefined);
    setActiveThreadId(threadId);
  };
  const jumpToMessage = (m: TeamMessage) => {
    openThread(m.threadId);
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

  // The task the open thread is about: pinned above it, and what a plain reply there is for.
  const pinned = activeThreadId
    ? threadTask(tasks.values(), activeThreadId, replyTask ?? threadEntry?.under?.task)
    : undefined;
  const replyBot =
    pinned &&
    view.bots.find((b) => b.id === pinned.botId && room.bots.includes(b.id) && !b.externalProvider);
  const answerable = (() => {
    // A task its host ended or paused shows no question, so a reply there is not an answer.
    if (!pinned || !taskLive(pinned)) return undefined;
    const { source, agent } = taskChat(pinned, user, fleet) ?? {};
    const connection = source?.canEdit ? source.connection.transport : null;
    const asked = typedQuestion(agent);
    return agent && connection && asked ? { ...asked, sessionId: agent.id, connection } : undefined;
  })();

  const name = roomName(room, view, user);
  // A new bot's DM, before the person has written: what it can be put to work on (Devin-style).
  const showStarters =
    !!bot &&
    !bot.externalProvider &&
    !local &&
    !!thread.data &&
    !before &&
    !sending &&
    !mainWorking.length &&
    allMessages.length > 0 &&
    allMessages.every((m) => m.botId === bot.id);

  const sendMessage = async (threadId: string | null, alternate = false) => {
    const busy = threadId ? threadPending : pending;
    // Dictation can supply its final words and submit before the next render.
    const submitted = threadId ? readReply() : readDraft();
    if (publishing && !threadId) return;
    if (!threadId && selected) {
      const chat = attachment?.chats.find(
        (c) =>
          c.machineId === selected.machineId &&
          c.sessionId === selected.sessionId &&
          c.projectId === selected.projectId,
      );
      if (!sharing || !chat) {
        setError("This chat is no longer available to share.");
        setSelected(undefined);
        return;
      }
      const note = submitted?.text ?? "";
      if (busy || note.length > 2000) return;
      setError("");
      setPublishing(true);
      try {
        await sharing.share(chat, { kind: "channel", id }, "read", note.trim());
        if (submitted) clearDraft(submitted);
        setSelected((current) => (current === selected ? undefined : current));
        thread.resource.invalidate();
        void thread.refresh();
      } catch (e) {
        setError(describeAuthError(e));
      } finally {
        setPublishing(false);
      }
      return;
    }
    if (externalBlocked || local?.disabled || !submitted?.text.trim() || busy) return;
    const { text } = submitted;
    const fail = (text: string) => (threadId ? setThreadError({ threadId, text }) : setError(text));
    if (text.length > 4000) {
      fail("Shorten your message to 4,000 characters before sending.");
      return;
    }
    const botCount = local ? 0 : addressedBots(text, room, view);
    // A plain reply to your bot's question goes straight to the chat that asked it. A question that
    // arrived while someone typed an instruction must not take the instruction as its answer.
    const asking =
      threadId &&
      replyBot &&
      !namesSomeone(text, room, view) &&
      answerable?.pending.id === submitted.under?.question
        ? answerable
        : undefined;
    const info = home.data;
    if (botCount && info && info.micros < info.turnReserve * botCount) {
      // The composer already shows the shortfall. Keyboard and dictation submits
      // recheck the latest text here, even before the next paint.
      void home.refresh();
      return;
    }
    const binding = botCount ? target : null;
    const ref = threadId ? threadRetry : retry;
    // Equivalent keyboard gestures must replay a lost machine receipt, even for queue-only commands.
    const prompt = local?.prepare(text, alternate);
    const key = prompt?.key ?? JSON.stringify([text, binding, threadId]);
    if (key !== ref.current.key) ref.current = { key, id: crypto.randomUUID() };
    const setSending = threadId ? setThreadPending : setPending;
    setSending({
      // The id the message is stored under, so the bubble shown while sending is the stored one's
      // from the frame that one arrives: never both, and never a row keyed again.
      id: prompt?.stored(ref.current.id) ?? ref.current.id,
      at: new Date().toISOString(),
      draft: submitted,
      threadId,
    });
    if (threadId) setThreadError(null);
    else setError("");
    try {
      if (prompt) {
        await prompt.send(ref.current.id);
        clearDraft(submitted);
        ref.current.key = "";
        return;
      }
      if (asking) {
        const { outcome } = await asking.connection.requestAgent(
          {
            kind: "respond",
            sessionId: asking.sessionId,
            pendingId: asking.pending.id,
            answers: { [asking.question.id]: [text.trim()] },
          },
          ref.current.id,
        );
        if (outcome.status === "error") throw new Error(outcome.message);
      }
      await api.sendTeamMessage(teamId, id, {
        id: ref.current.id,
        text,
        binding,
        ...(asking ? { answer: true } : {}),
        ...(external ? { external } : {}),
        // Names the task shown above the thread. The server files the reply under the same thread.
        ...(threadId ? { threadId: pinned?.messageId ?? threadId } : {}),
      });
      if (threadId) clearReply(submitted);
      else clearDraft(submitted);
      ref.current.key = "";
      // A poll already in flight can predate this message.
      thread.resource.invalidate();
      if (bot) await thread.refresh();
      else void thread.refresh();
    } catch (e) {
      fail(describeAuthError(e));
      if (!local) void thread.refresh();
    } finally {
      setSending(null);
      if (!local) {
        void data.refresh();
        void home.refresh();
      }
    }
  };

  const updateMessage = async (command: MessageAction) => {
    if (local) return false;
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
      // Changing the message a chat was shared with pauses its bot: show that now, not on the
      // next look.
      if (command.kind === "edit_message") void hostJobs?.refresh();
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
    if (!mine) return;
    // Daemon history is immutable. Recall the prompt as a new draft instead.
    if (local) setDraft(mine.text);
    else setEditing(mine.id);
  };
  const cardProps = {
    view,
    actions: history.actions,
    machine,
    workspace,
    connection: conn,
    teamId,
    onSettled: () => Promise.all([thread.refresh(), data.refresh()]),
  };

  const taskScope: TaskScope = {
    ...cardProps,
    refresh: () => Promise.all([thread.refresh(), data.refresh()]),
    reply: (task) => {
      openThread(task.threadId);
      setReplyTask(task.id);
      // A phone's thread opens without its keyboard. Reply asks for it.
      window.setTimeout(() => threadComposer.current?.focus({ preventScroll: true }), 50);
    },
    botSettings: setSettingsFor,
  };

  const people = view.members.filter((m) => room.people.includes(m.id));
  const peer = people.find((p) => p.id !== user);
  const bots = view.bots.filter((b) => room.bots.includes(b.id));
  const left = joinable(view, room, {
    user,
    externalChannels: home.data?.externalChannels,
    solo: !!place.solo,
  });
  const canAdd = left.people.length + left.bots.length > 0;
  const activeParent = activeThreadId ? messageById.get(activeThreadId) : undefined;
  const activeReplies = activeThreadId ? (repliesByThread.get(activeThreadId) ?? []) : [];

  // Opened from a stuck task, over the channel it is in.
  const taskBot = view.bots.find((b) => b.id === settingsFor && b.owner === user);
  // Its automations live in its own chat, not in the channel the task is in.
  const taskBotRoom = view.rooms.find(
    (r) =>
      r.kind === "dm" && r.bots.includes(settingsFor ?? "") && !!user && r.people.includes(user),
  );
  const customized = bot ?? taskBot;
  const updateBotModel = async (botId: string, model: string) => {
    await api.teamCommand(teamId, { kind: "configure_bot", botId, model });
    await data.refresh();
  };

  const botWorking = local?.working ?? mainWorking.length > 0;

  // The avatar of the reply to `prompt`, the same one while it is written and once it is stored.
  const keptAvatar = (prompt: string, working: boolean, state?: CharacterState) =>
    bot &&
    keeper.keep(
      "reply:" + prompt,
      <BotAvatar
        name={bot.name}
        appearance={bot.appearance}
        size={24}
        working={working}
        state={state}
      />,
    );

  // A personal bot's turn is one row from working to the words it writes (BubbleLive), as a team
  // bot's is: the reply being written is drawn in the working row's place, not as a row of its own
  // above it, so its first words take the dots' place and nothing moves when the status goes. Its
  // avatar is kept (useAvatarKeeper): one avatar throughout, which moves to the stored reply when
  // the turn ends. A reply followed by more work (a tool) is a message of its own, and the working
  // row under it takes the avatar.
  const personalTurn = (() => {
    if (!local || !bot) return undefined;
    const face = local.face ?? THINKING_ALOUD;
    const promptIndex = topMessages.findLastIndex((m) => m.userId === user);
    const prompt = sending?.id ?? topMessages[promptIndex]?.id;
    if (!prompt) return undefined;
    const tail = topMessages.at(-1);
    const reply =
      !sending && tail?.botId && promptIndex < topMessages.length - 1 ? tail : undefined;
    const live = reply && local.working && reply.id === local.writing ? reply : undefined;
    const working = !live && (local.working || face.state === "needsInput" || !!sending);
    // What the row comes after: the reply joins that message's group once it is stored when it is
    // the bot's own (its checklist), so the row keeps that group's spacing from the start. Before
    // any reply, the row's time is the message's own.
    const after = live ? topMessages[topMessages.indexOf(live) - 1] : sending ? undefined : tail;
    const grouped = !!after?.botId && sameGroup(after, live ?? after);
    return {
      face,
      grouped,
      shown: steadyFace ?? face,
      prompt,
      live,
      working,
      before: working ? reply?.id : undefined,
    };
  })();

  // A connected bot's answer is awaited in the chat, where it will appear.
  const lastTop = topMessages.at(-1);
  // The newest message of a person's: with several awaited, an answer to an earlier one does not
  // restart the wait for this one.
  const lastAsked = topMessages.findLast((m) => m.userId && !m.deletedAt);
  const askedAt = sending
    ? Date.parse(sending.at)
    : lastAsked
      ? Date.parse(lastAsked.createdAt)
      : undefined;
  const externalWait = external
    ? externalWaiting(remote.data?.external, {
        sending: !!sending,
        unanswered: !!lastTop?.userId && !lastTop.deletedAt,
        askedAt,
        now,
      })
    : undefined;

  const renderWorking = (inThread: boolean) => {
    const turns = inThread ? threadWorking : mainWorking;
    const outgoing = inThread ? sendingReply : sending;
    if (bot && outgoing) arrivals.shown(outgoing.id);
    // A personal bot's reply, written in its turn's row or arriving whole, keeps that row's avatar
    // and does not arrive again once it is stored (Arrivals).
    if (!inThread && personalTurn?.live)
      arrivals.streamed(personalTurn.prompt, personalTurn.live.text);
    else if (!inThread && personalTurn?.working) arrivals.waiting(personalTurn.prompt);
    return (
      <>
        {outgoing &&
          bot &&
          !inThread &&
          startsStretch(topMessages.at(-1)?.createdAt, outgoing.at) && (
            // The divider the stored message will start, so nothing moves when it replaces this.
            <TimeDivider at={outgoing.at} first={!topMessages.length} />
          )}
        {outgoing &&
          (bot ? (
            // Sending: your bubble. Its toolbar takes no room once it is sent, so nothing moves,
            // and the message that replaces it carries on its arrival (Arrivals.resume).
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
        {
          // One list, keyed by your message: the row that worked before the turn existed and the
          // turn's own row are the same row, so nothing in it mounts again.
          (turns.length
            ? turns.map((turn, index) => ({ prompt: turn.messageId, turn, index }))
            : bot && outgoing && !local && !external
              ? [{ prompt: outgoing.id, turn: undefined, index: 0 }]
              : []
          ).map(({ prompt, turn, index }) => {
            if (bot) arrivals.waiting(prompt);
            return (
              <StreamingReply
                key={bot ? prompt : (turn?.id ?? prompt)}
                avatar={
                  bot &&
                  keptAvatar(prompt, index === 0, talking.has(prompt) ? "success" : undefined)
                }
                arriveAfter={bot && arrivals.entranceLeft(prompt, duration("base"))}
                team={teamId}
                room={id}
                turn={turn}
                bot={bot}
                view={view}
                direct={!!bot}
                showWorking={!bot || index === 0}
                resource={thread.resource}
                nearEnd={inThread ? nearThreadEnd : nearEnd}
                end={inThread ? threadEnd : end}
                onText={(prompt, text) => arrivals.streamed(prompt, text)}
                onTalking={startedTalking}
              />
            );
          })
        }
        {!inThread && personalTurn && (personalTurn.live || personalTurn.working) && (
          <BubbleLive
            key={"live:" + personalTurn.prompt}
            {...(personalTurn.live
              ? {
                  "data-team-stream": personalTurn.live.id,
                  "aria-busy": true,
                  "aria-live": "off",
                }
              : {
                  role: "status",
                  "aria-label": workingLabel(personalTurn.shown.label),
                  "data-team-working": "",
                })}
            className="selectable wrap-anywhere"
            grouped={personalTurn.grouped}
            status={personalTurn.shown.word}
            loader={personalTurn.shown.loader}
            arriveAfter={
              outgoing ? arrivals.entranceLeft(outgoing.id, duration("base")) : undefined
            }
            text={personalTurn.live?.text ?? ""}
            paced
            id={personalTurn.live?.id}
            fromStart={arrivals.waited(personalTurn.prompt)}
            avatar={keptAvatar(
              personalTurn.prompt,
              personalTurn.face.state !== "needsInput",
              personalTurn.live ? "success" : personalTurn.shown.state,
            )}
          >
            {(written) => <BotAnswer streaming>{written}</BotAnswer>}
          </BubbleLive>
        )}
        {turns.length === 0 &&
          !personalTurn &&
          (local?.working ||
            local?.face?.state === "needsInput" ||
            (!inThread && externalWait) ||
            (outgoing && (!bot || local))) && (
            <WorkingRow
              bot={bot}
              direct={!!bot}
              face={(!inThread && externalWait) || local?.face}
              quiet={!inThread && externalWait?.state === "needsInput"}
              arriveAfter={
                outgoing ? arrivals.entranceLeft(outgoing.id, duration("base")) : undefined
              }
            />
          )}
      </>
    );
  };

  const renderMessage = (
    m: TeamMessage,
    previous: TeamMessage | undefined,
    options: { allowReply: boolean; next?: TeamMessage | undefined },
  ) => {
    const share = shareCards.get(m.id);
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

    const task = m.deletedAt ? undefined : tasks.get(m.id);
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
        local={onMachine}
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
        reply={options.allowReply && !external ? () => openThread(m.id) : undefined}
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
        // The thread open in the panel: the soft fill of a selected row, at once.
        aria-current={m.id === activeThreadId || undefined}
        onClick={() => openThread(m.id)}
        className="group/thread mt-ds-1 inline-flex min-h-[28px] max-w-full items-center gap-ds-2 rounded-ds-md px-ds-2 text-xs outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus aria-[current=true]:bg-fill-active"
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
        <ChevronRight className="size-ds-icon-xs text-fg-secondary opacity-0 transition-opacity duration-(--ds-motion-duration-fast) group-hover/thread:opacity-100" />
      </button>
    );
    // A bot conversation is bubble chat (team/bot-bubbles.tsx); people and channels keep rows.
    if (bot) {
      const arriving = arrivals.arrives({
        id: m.id,
        createdAt: m.createdAt,
        text: m.text,
        fromBot: !!m.botId,
      });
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
      ) : local && m.botId ? (
        // A personal bot's reply is written in place: one bubble while it is written and after, so
        // finishing mounts nothing again. It grows and fades its new words in.
        <WrittenBubble data-team-text="" text={m.text} fromStart={arriving} id={m.id}>
          {(written) => (
            <>
              <BotAnswer streaming={written.length < m.text.length}>{written}</BotAnswer>
              {edited}
            </>
          )}
        </WrittenBubble>
      ) : m.botId && replyParts(m.text).length > 1 ? (
        // Written as chat: a bubble per paragraph, as it streamed (reply-parts.ts).
        <BubbleParts
          data-team-text=""
          parts={replyParts(m.text).map((part, index, all) => (
            <Fragment key={index}>
              <BotAnswer>{part}</BotAnswer>
              {index === all.length - 1 && edited}
            </Fragment>
          ))}
        />
      ) : (
        <BotBubble data-team-text="">
          {m.botId ? <BotAnswer>{m.text}</BotAnswer> : <MentionText text={m.text} view={view} />}
          {edited}
        </BotBubble>
      );
      const files = mine && !m.deletedAt && local?.attachments(m.id);
      const last = !sameGroup(m, options.next);
      const resumed = arrivals.resume(m.id, duration("base"));
      // A reply that was streaming keeps the avatar it streamed beside.
      const replyTo = m.botId ? arrivals.replyTo(m.id) : undefined;
      return (
        <BubbleArticle
          key={m.id}
          data-team-message={m.id}
          className={cn(
            "selectable rounded-ds-sm transition-colors duration-(--ds-motion-duration-fast)",
            m.pinnedAt && "bg-fill-control",
            highlightedId === m.id && "bg-fill-active",
          )}
        >
          <BubbleRow
            side={mine ? "own" : "bot"}
            still={!arriving && resumed === null}
            style={resumed === null ? undefined : { animationDelay: `-${Math.round(resumed)}ms` }}
            first={!grouped}
            last={last}
            avatar={
              m.id === personalTurn?.before
                ? // A personal bot's reply with its turn still working below it: the working row
                  // has the avatar.
                  null
                : (last && replyTo && keptAvatar(replyTo, false, "success")) ||
                  (local && bot && m.botId && arriving ? (
                    // A personal bot's first words while you watch: it is pleased once (`success`
                    // settles to idle by itself).
                    <BotAvatar
                      name={bot.name}
                      appearance={bot.appearance}
                      size={24}
                      state="success"
                    />
                  ) : (
                    <AuthorAvatar author={author} size={24} />
                  ))
            }
            above={
              (m.pinnedAt || saved || files) && (
                <>
                  {files}
                  {(m.pinnedAt || saved) && (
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
                  )}
                </>
              )
            }
            bubble={bubble}
            toolbar={actions}
            below={
              <>
                <MessageCards cards={cardsOf(m)} {...cardProps} />
                {sharing && share && !m.deletedAt && (
                  <div className="mt-ds-1">
                    <ShareCard share={share} host={null} onOpen={() => sharing.select(share.id)} />
                  </div>
                )}
                {!m.deletedAt && mine && <SharePaused messageId={m.id} />}
                {m.followUpNeedsCredits && (
                  <p className="mt-ds-1 text-xs text-fg-secondary">
                    Only you can see this. The bot couldn’t follow up because you have insufficient
                    credits. Check Settings → {compact ? "Usage" : "Billing & usage"}.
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
          "selectable group/msg relative rounded-ds-sm transition-colors duration-(--ds-motion-duration-fast)",
          // Its avatar and its content are on the column's edges, as the composer's are; the fill
          // under the pointer reaches past them.
          "-mx-ds-3 grid items-start gap-x-ds-2 px-ds-3 hover:bg-fill-hover",
          // A phone has its actions at the end.
          compact ? "grid-cols-[36px_minmax(0,1fr)_auto]" : "grid-cols-[36px_minmax(0,1fr)]",
          // The hover toolbar is over the gap (useToolbarPlace).
          grouped ? "py-px" : "mt-ds-4 py-ds-1",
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
              <MessageAuthor author={author} className="font-bold" />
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
          ) : task ? (
            <BotTask task={task} scope={taskScope} inThread={inThread} />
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
          {sharing && share && !m.deletedAt && (
            <div className="mt-ds-1">
              <ShareCard share={share} host={null} onOpen={() => sharing.select(share.id)} />
            </div>
          )}
          {!m.deletedAt && mine && <SharePaused messageId={m.id} />}
          {m.followUpNeedsCredits && (
            <p className="mt-ds-1 text-xs text-fg-secondary">
              Only you can see this. The bot couldn’t follow up because you have insufficient
              credits. Check Settings → {compact ? "Usage" : "Billing & usage"}.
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
      selector={
        local ? (
          local.rename
        ) : external && bot ? (
          // An external bot's settings have no name; its pencil still renames it.
          <ManagedBotRename bot={bot} teamId={teamId} user={user} refresh={data.refresh} />
        ) : (
          bot?.owner === user && <EditBotButton onClick={() => setBotSettingsOpen(true)} />
        )
      }
      // On a phone a bot's conversation names it under its avatar (the Agent header), not in this
      // row, and its avatar shares the row's band; the conversation scrolls under both.
      overlay={!!bot}
      ownRow={!!(activeParent || activeShare)}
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
          if (tab !== "Messages") {
            setTab("Messages");
            setSearchOpen(true);
            requestAnimationFrame(() => searchInput.current?.focus());
            return;
          }
          setSearchOpen((v) => {
            if (v) setSearchQuery("");
            return !v;
          });
        }}
      >
        <Search className="size-ds-icon-sm" />
      </Button>
      {local ? (
        local.settings
      ) : external && bot ? (
        <ExternalSettings
          key={id}
          bot={bot}
          teamId={teamId}
          status={remote.data?.external}
          refresh={refreshExternal}
          open={botSettingsOpen}
          onOpenChange={setBotSettingsOpen}
        />
      ) : bot ? (
        <BotSettings
          key={id}
          teamId={teamId}
          room={id}
          bot={bot}
          view={view}
          working={mainWorking.length > 0}
          onCustomize={() => setCustomizingBot(true)}
          onModel={(model) => updateBotModel(bot.id, model)}
          open={botSettingsOpen}
          onOpenChange={setBotSettingsOpen}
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
              {canAdd && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Add people or bots"
                  title="Add people or bots"
                  onClick={() => setChannelSettings("add")}
                >
                  <UserPlus className="size-ds-icon-sm" />
                </Button>
              )}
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
                    <span className="min-w-0 truncate">{p.name}</span>
                    {p.id === user && (
                      <Badge variant="secondary" size="sm">
                        You
                      </Badge>
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
      {bot && !compact && <FloatBack room={id} />}
    </TeamHeader>
  );

  return (
    <section data-team-conversation="" className="relative isolate flex h-full min-h-0">
      <ChannelDiscovery
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          (activeParent || activeShare) && "max-sm:invisible",
        )}
        sharing={sharing}
        roomId={id}
        view={view}
        messages={allMessages}
        tab={tab}
        change={setTab}
        header={!docked && header}
        overlaid={!docked && !!bot && compact}
        jump={jumpToMessage}
        loadEarlier={moreResults}
        earlier={resultsFooter}
      >
        {searchOpen && (
          <div
            className={cn(
              "px-ds-gutter py-ds-2",
              // The tabs already start below the header when the room has them.
              bot && compact && !sharing?.discovery && "mt-ds-header",
            )}
            data-team-search=""
          >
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
                    room.kind === "channel"
                      ? `Search in ${channelLabel(room)}…`
                      : `Search in ${name}…`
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
                <div
                  tabIndex={0}
                  {...searchPaging}
                  className="mt-ds-2 max-h-52 overflow-y-auto rounded-ds-lg bg-surface-raised p-ds-1"
                >
                  {searchMatches.length > 0 ? (
                    searchMatches.map((m) => {
                      const author = authorOf(view, m);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => jumpToMessage(m)}
                          className="flex w-full items-start gap-ds-2 rounded-ds-sm px-ds-2 py-ds-2 text-left transition-colors duration-(--ds-motion-duration-fast) outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
                        >
                          <AuthorAvatar author={author} size={20} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-ds-2 text-xs">
                              <MessageAuthor author={author} className="font-medium" />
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
                    <EmptyState compact title="No matching messages" />
                  )}
                  {resultsFooter}
                </div>
              )}
            </div>
          </div>
        )}
        {/* Its own layer, so what floats over the log (the Agent header and its band) stays under a
            side panel (a thread) that opens over the column on a narrow window. */}
        <div className="relative isolate flex min-h-0 flex-1 flex-col">
          {bot && !docked && (
            // Floats over the top of the log like an identity, as the Supervisor's page keeps its
            // avatar and name; messages scroll under it through the edge blur.
            <FloatingAgentHeader band={!searchOpen}>
              <AgentHeader
                name={name}
                avatar={
                  // The owner opens the bot's settings from it, as from the floating chat's.
                  (local ? local.edit : !external && bot.owner === user) ? (
                    <BotAvatarButton
                      name={bot.name}
                      onClick={() => (local?.edit ? local.edit() : setBotSettingsOpen(true))}
                    >
                      <BotAvatar
                        name={bot.name}
                        appearance={bot.appearance}
                        size={56}
                        working={botWorking}
                        animate
                      />
                    </BotAvatarButton>
                  ) : (
                    <BotAvatar
                      name={bot.name}
                      appearance={bot.appearance}
                      size={56}
                      working={botWorking}
                      animate
                    />
                  )
                }
              />
            </FloatingAgentHeader>
          )}
          {/* Messages fade out at the panel's top and above the composer. */}
          <EdgeFade scroller={log} size="large" className="flex-1 bg-surface">
            <div
              ref={log}
              role="log"
              aria-label="Conversation"
              data-content-panel={docked ? "body" : undefined}
              data-agent-log={bot ? "" : undefined}
              // One column for every conversation (a bot, a person or a channel): the reading width,
              // centred inside the page gutters.
              // Under the floating Agent header, whose own 16 leads to whatever comes first.
              // Its own layer, so what is raised inside it (a bot's avatar over the toolbars,
              // BubbleRow) stays under the fades.
              className={cn(
                "isolate min-h-0 flex-1 overflow-y-auto px-ds-gutter",
                bot &&
                  !docked &&
                  "scroll-pt-[calc(var(--agent-header-height)+var(--ds-space-8))] pt-(--agent-header-height)",
              )}
              tabIndex={0}
              {...paging.input}
              onScroll={(e) => {
                const log = e.currentTarget;
                if (log.scrollTop === scrolledTo.current) return;
                const up = log.scrollTop < scrolledTo.current;
                scrolledTo.current = log.scrollTop;
                if (wrapped.current !== null && log.clientWidth !== wrapped.current) return;
                // The glide's own steps: it is on its way to the end.
                if (gliding(log)) return;
                paging.scroll(log, up ? "earlier" : "newer");
                nearEnd.current =
                  !hasNewer &&
                  atEnd(log.scrollHeight - log.scrollTop - log.clientHeight, up, nearEnd.current);
                setAway(!nearEnd.current);
                if (nearEnd.current) setNewBelow(false);
              }}
            >
              {hasEarlier && (
                <div role="status" className="h-ds-5 text-center text-xs text-fg-secondary">
                  {(loadingHistory || machineHistory?.loading === "earlier") &&
                    "Loading earlier messages…"}
                </div>
              )}
              <div
                ref={bot ? followFoot : undefined}
                data-bubble-chat={bot ? "" : undefined}
                className={cn(
                  "mx-auto w-full max-w-ds-reading",
                  bot && !docked ? "pb-ds-group" : "py-ds-group",
                  // Nothing said yet: its empty state is in the middle.
                  !bot && !topMessages.length && "flex min-h-full flex-col",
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
                {bot && thread.data && !hasEarlier && allMessages[0]?.botId !== bot.id && (
                  <BotGreeting
                    key={bot.id}
                    bot={bot}
                    status={remote.data?.external}
                    {...(lender ? { lender } : {})}
                    empty={!allMessages.length && !sending && !thread.error}
                  />
                )}
                {!bot && room.kind === "channel" && !thread.data && !thread.error && (
                  <div role="status" className="motion-safe:animate-pulse">
                    <span className="sr-only">Loading conversation</span>
                    <BotTaskSkeleton />
                  </div>
                )}
                {!topMessages.length && !bot && (room.kind !== "channel" || !!thread.data) && (
                  <EmptyState
                    icon={
                      room.kind !== "channel" ? (
                        <MessageSquare />
                      ) : room.visibility === "private" ? (
                        <Lock />
                      ) : (
                        <Hash />
                      )
                    }
                    title={
                      room.kind === "channel"
                        ? "This is the start of " +
                          (room.visibility === "private" ? name : channelLabel(room))
                        : "Your chat with " + name + " starts here"
                    }
                    description={
                      room.kind !== "channel"
                        ? undefined
                        : room.description ||
                          (place.solo
                            ? "Type @ to mention your bots."
                            : "Type @ to mention teammates or bots.")
                    }
                  />
                )}
                {topMessages.map((m, i) => {
                  // Being written: drawn in the turn's own row (personalTurn), below.
                  if (m === personalTurn?.live) return null;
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
                      {bot &&
                        !local &&
                        jobAnchors
                          .get(m.id)
                          ?.map((asked) => (
                            <MessageJobs
                              key={asked}
                              teamId={teamId}
                              roomId={id}
                              messageId={asked}
                              bots={view.bots}
                              repliedAt={lastOwnAt}
                            />
                          ))}
                    </Fragment>
                  );
                })}
                {hasNewer ? (
                  <div role="status" className="h-ds-5 text-center text-xs text-fg-secondary">
                    {machineHistory?.loading === "newer" && "Loading newer messages…"}
                  </div>
                ) : (
                  renderWorking(false)
                )}
                {showStarters && bot && (
                  <BotStartersCard
                    bot={bot}
                    teamId={teamId}
                    roomId={id}
                    disabled={!!pending || publishing}
                    onSend={(prompt) => {
                      setDraft(prompt);
                      void sendMessage(null);
                    }}
                    onType={() => composer.current?.focus()}
                  />
                )}
                <div ref={end} />
              </div>
            </div>
          </EdgeFade>
          <JumpToLatest
            show={away || hasNewer}
            room={bot ? undefined : TYPING_LINE}
            label={newBelow ? "New messages" : "Jump to latest"}
            fresh={newBelow}
            onClick={() => {
              nearEnd.current = true;
              setAway(false);
              setNewBelow(false);
              if (hasNewer) void machineHistory?.load("latest");
              else showEnd(end.current);
            }}
          />
        </div>
        <div className="w-full px-ds-gutter pb-ds-group">
          <div
            className={cn(
              "mx-auto max-w-ds-reading",
              !docked && !activeParent && !activeShare && "dock-aware-composer",
            )}
          >
            {(historyError || machineHistory?.error) && (
              <div className="flex items-center justify-center gap-ds-2 text-xs">
                {historyError && <span role="alert">{historyError}</span>}
                <Button size="sm" variant="ghost" onClick={paging.retry}>
                  Retry loading messages
                </Button>
              </div>
            )}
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
            {local?.feedback}
            {external && (
              <ExternalStatus
                provider={external}
                status={remote.data?.external}
                shared={!!lender}
                onSetUpReplies={() => setBotSettingsOpen(true)}
              />
            )}
            {/* A docked chat has no header, so "Set up replies" needs its settings here. */}
            {external && bot && docked && (
              <ExternalSettings
                key={id}
                bot={bot}
                teamId={teamId}
                status={remote.data?.external}
                refresh={refreshExternal}
                open={botSettingsOpen}
                // With no Settings button to return to, focus goes back to the composer.
                onOpenChange={(open) => {
                  setBotSettingsOpen(open);
                  if (!open) requestAnimationFrame(() => composer.current?.focus());
                }}
                trigger={false}
              />
            )}
            <TeamComposer
              local={local}
              attachment={attachment}
              docked={docked}
              teamId={teamId}
              threadId={null}
              input={composer}
              mode={bot ? "agent" : "slack"}
              room={room}
              view={view}
              user={user}
              model={!local && !external && bot && bot.owner === user ? bot.model : undefined}
              onModel={
                !local && !external && bot && bot.owner === user
                  ? (next) => updateBotModel(bot.id, next)
                  : undefined
              }
              onEditLast={() => editLast(topMessages)}
              draft={draft}
              onDraft={setDraft}
              pending={!!pending || externalBlocked || publishing}
              onSend={(alternate) => void sendMessage(null, alternate)}
              placeholder={
                bot
                  ? "Message @" + bot.name
                  : room.kind === "channel"
                    ? "Message " + channelLabel(room)
                    : "Message " + name
              }
            />
          </div>
        </div>
      </ChannelDiscovery>

      <SidePanelPresence key={activeShare?.id ?? id}>
        {sharing && activeShare ? (
          <SharedChatPanel
            sharing={sharing}
            share={activeShare}
            host={view.members.find((m) => m.id === activeShare.hostId)?.name ?? "Former member"}
          />
        ) : activeParent ? (
          <ThreadPanel
            header={(beside) => (
              <>
                {!beside && (
                  <PaneHeaderButton
                    aria-label="Back to conversation"
                    onClick={() => setActiveThreadId(null)}
                  >
                    <ArrowLeft />
                  </PaneHeaderButton>
                )}
                <SidePanelTitle
                  icon={<MessageSquare />}
                  detail={room.kind === "channel" ? <ChannelName channel={room} /> : name}
                >
                  Thread
                </SidePanelTitle>
                <SidePanelClose label="Close thread" onClick={() => setActiveThreadId(null)} />
              </>
            )}
          >
            {pinned && (
              // Above the replies rather than among them, so it says how the work goes however
              // long they get.
              <div className="shrink-0 border-b border-border-subtle bg-surface px-ds-4 py-ds-3">
                <BotTask key={pinned.id} task={pinned} scope={taskScope} inThread />
              </div>
            )}
            <div className="relative flex min-h-0 flex-1 flex-col">
              <EdgeFade scroller={threadLog} size="large" className="flex-1 bg-surface">
                <div
                  ref={threadLog}
                  // Its own layer, as the conversation's is: raised avatars stay under the fades.
                  className="isolate min-h-0 flex-1 overflow-y-auto px-ds-4 py-ds-group"
                  onScroll={(event) => {
                    const list = event.currentTarget;
                    nearThreadEnd.current =
                      list.scrollHeight - list.scrollTop - list.clientHeight < 56;
                    setAwayInThread(nearThreadEnd.current ? null : activeParent.id);
                  }}
                >
                  {pinned?.messageId !== activeParent.id &&
                    renderMessage(activeParent, undefined, { allowReply: false })}
                  {home.data?.botJobs &&
                    !local &&
                    room.kind === "channel" &&
                    !activeParent.deletedAt &&
                    (!pinned || taskEnded(pinned)) && (
                      <ThreadJobs
                        key={activeParent.id}
                        teamId={teamId}
                        roomId={id}
                        threadId={activeParent.id}
                        askOnly={!!thread.data?.tasks}
                      />
                    )}
                  <div className="my-3 flex items-center gap-3">
                    {activeReplies.length > 0 && (
                      <span className="text-xs font-medium text-fg-secondary">
                        {activeReplies.length} {activeReplies.length === 1 ? "reply" : "replies"}
                      </span>
                    )}
                    <span className="h-px flex-1 bg-border/70" />
                  </div>
                  {activeReplies.map((r, i) =>
                    r.id === pinned?.messageId
                      ? null
                      : renderMessage(r, activeReplies[i - 1], {
                          allowReply: false,
                          next: activeReplies[i + 1],
                        }),
                  )}
                  {renderWorking(true)}
                  <div ref={threadEnd} />
                </div>
              </EdgeFade>
              <JumpToLatest
                show={awayInThread === activeParent.id}
                room={bot ? undefined : TYPING_LINE}
                onClick={() => showEnd(threadEnd.current)}
              />
            </div>
            {/* In the page's corner its Send stays clear of the bots there, as the page's does. */}
            <div className="pr-[max(var(--bot-rail-inset,0px),var(--ds-space-4))] pb-ds-group pl-ds-4">
              {!bot && (
                <TypingIndicator
                  typing={thread.data?.typing}
                  members={view.members}
                  user={user}
                  threadId={activeParent.id}
                />
              )}
              {threadError?.threadId === activeParent.id && (
                <p role="alert" className="mb-ds-2 text-xs text-status-danger">
                  {threadError.text}
                </p>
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
                onDraft={(text) =>
                  setThreadDraft(
                    text,
                    pinned && { task: pinned.id, question: answerable?.pending.id },
                  )
                }
                pending={!!threadPending}
                onSend={() => void sendMessage(activeParent.id)}
                placeholder={replyBot ? "Reply to " + replyBot.name : "Reply…"}
                goesTo={replyBot && !namesSomeone(threadDraft, room, view) ? replyBot : undefined}
              />
            </div>
          </ThreadPanel>
        ) : null}
      </SidePanelPresence>

      {taskBot && (
        <BotSettings
          open
          onOpenChange={(open) => !open && setSettingsFor(undefined)}
          trigger={false}
          teamId={teamId}
          room={taskBotRoom?.id ?? id}
          bot={taskBot}
          view={view}
          working={false}
          onCustomize={() => setCustomizingBot(true)}
          onModel={(model) => updateBotModel(taskBot.id, model)}
        />
      )}
      {customizingBot && customized && customized.owner === user && (
        <CustomizeBotDialog
          botName={customized.name}
          initialAppearance={customized.appearance}
          onSave={async (appearance) => {
            await api.teamCommand(teamId, {
              kind: "configure_bot",
              botId: customized.id,
              appearance,
            });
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
          onClose={() => setChannelSettings(null)}
        />
      )}
      {/* After every row has asked for its avatar. */}
      {keeper.portals()}
    </section>
  );
}

// The inverse of the floating chat's Expand: the title bar's last control, after Settings, the size
// of the row's other icon buttons.
function FloatBack({ room }: { room: string }) {
  // Leaving this page by any other route drops the way back, so it is never reused later.
  useEffect(() => holdWayBack(room), [room]);
  if (!useCanFloat(room)) return null;
  return <ChatSizeButton to="floating" size="icon-sm" onClick={() => float(room)} />;
}
