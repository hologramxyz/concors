import { useContext, useEffect, useMemo, useRef, useState } from "react";
import type { TeamMessage, TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { ChevronRight, Hash, Info, MessageSquare, SmilePlus, UserPlus, X } from "lucide-react";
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
import { useApiResource } from "@/data/api-resource";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { AvatarStack, BotAvatar, PersonAvatar } from "./avatars";
import { MessageCards } from "./cards";
import { TeamComposer } from "./composer";
import { QUICK_EMOJIS } from "./emojis";
import { ConversationDialog } from "./forms";
import { workspaceContext } from "./machine";
import { runOnce, runsHere } from "./actions";
import { AuthorAvatar, MentionText, TeamHeader } from "./parts";
import { authorOf, roomName, shortTime, useTeam } from "./state";

const QUICK_REACTIONS = ["👍", "🔥", "👀", "✅"] as const;

function WorkingRow({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <div className="my-2 flex items-center gap-3 px-2 py-1" aria-live="polite" data-team-working="">
      <BotAvatar name={name} size={size} working />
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
  const { user, data, home, markSeen, openSettings } = useTeam();
  const room = view.rooms.find((r) => r.id === id);
  const thread = useApiResource("team-room:" + teamId + ":" + id, () => api.teamRoom(teamId, id));
  const conn = useContext(TerminalConnectionContext);
  const [draft, setDraft] = useState(""),
    [threadDraft, setThreadDraft] = useState(""),
    [activeThreadId, setActiveThreadId] = useState<string | null>(null),
    [pending, setPending] = useState(false),
    [threadPending, setThreadPending] = useState(false),
    [error, setError] = useState(""),
    [adding, setAdding] = useState(false),
    [details, setDetails] = useState(true);
  const retry = useRef({ id: crypto.randomUUID(), key: "" });
  const threadRetry = useRef({ id: crypto.randomUUID(), key: "" });
  const end = useRef<HTMLDivElement>(null);
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveThreadId(null);
    setThreadDraft("");
  }, [id]);

  useEffect(() => {
    const i = setInterval(() => {
      if (document.visibilityState === "visible") void thread.resource.load(0, true);
    }, 2500);
    return () => clearInterval(i);
  }, [thread.resource]);

  const allMessages = useMemo(() => thread.data?.messages ?? [], [thread.data?.messages]);
  const allReactions = useMemo(() => thread.data?.reactions ?? [], [thread.data?.reactions]);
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

  useEffect(() => markSeen(id, lastAt), [id, lastAt, markSeen]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [topMessages.length, thread.data?.turns.length]);
  const activeReplyCount = activeThreadId ? (repliesByThread.get(activeThreadId)?.length ?? 0) : 0;
  useEffect(() => {
    if (activeThreadId) threadEnd.current?.scrollIntoView({ block: "nearest" });
  }, [activeThreadId, activeReplyCount]);

  const roomActions = thread.data?.actions;
  useEffect(() => {
    for (const action of roomActions ?? [])
      if (runsHere(action, machine, workspace, conn))
        runOnce(action, machine, conn, () => thread.refresh());
  }, [roomActions, conn, machine, workspace, thread]);

  if (!room) return <p className="p-6 text-muted-foreground">This conversation is unavailable.</p>;

  // Automatically bind the active (or first) local workspace when connected so agents can still
  // orchestrate local coding sessions without cluttering chat composers with a workspace dropdown.
  const project =
    workspace?.projects.find((p) => p.id === workspace.selection?.projectId) ??
    workspace?.projects[0];
  const bot = room.kind === "dm" ? view.bots.find((b) => room.bots.includes(b.id)) : undefined;
  const name = roomName(room, view, user);

  const sendMessage = async (text: string, threadId: string | null) => {
    const busy = threadId ? threadPending : pending;
    if (!text.trim() || busy) return;
    const binding = project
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
      if (threadId) setThreadDraft("");
      else setDraft("");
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
    actions: thread.data?.actions ?? [],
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
                  Agent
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
      phone="hidden"
      icon={
        room.kind === "channel" ? (
          <Hash className="size-4 text-muted-foreground" />
        ) : bot ? (
          <BotAvatar name={bot.name} size={20} />
        ) : (
          <PersonAvatar id={people.find((p) => p.id !== user)?.id ?? id} name={name} size={20} />
        )
      }
      title={name}
      detail={
        bot
          ? bot.owner === user
            ? "Your agent"
            : ownerName(view, bot.owner) + "’s agent"
          : undefined
      }
    >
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label="Members">
                <AvatarStack>
                  {people.slice(0, 4).map((p) => (
                    <PersonAvatar key={p.id} id={p.id} name={p.name} size={20} />
                  ))}
                  {bots.slice(0, 3).map((b) => (
                    <BotAvatar key={b.id} name={b.name} size={20} />
                  ))}
                </AvatarStack>
                <span className="tabular-nums">{people.length + bots.length}</span>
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
              {bots.map((b) => (
                <DropdownMenuItem key={b.id}>
                  <BotAvatar name={b.name} size={20} />@{b.name}
                  <span className="ml-auto text-xs text-muted-foreground">Agent</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {room.kind === "channel" && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Add people or agents"
              onClick={() => setAdding(true)}
            >
              <UserPlus />
            </Button>
          )}
        </>
      )}
    </TeamHeader>
  );

  return (
    <section className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        {header}
        <div role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-3 py-4 sm:px-6 sm:py-5">
            {bot && (
              <div className="flex flex-col items-center gap-2 pt-4 pb-6 text-center">
                <BotAvatar name={bot.name} size={56} working={mainWorking.length > 0} />
                <div className="text-lg font-semibold">@{bot.name}</div>
                <p className="max-w-md text-ui text-muted-foreground">{bot.instructions}</p>
              </div>
            )}
            {!topMessages.length && !bot && (
              <p className="py-10 text-center text-ui text-muted-foreground">
                {room.kind === "channel"
                  ? "This is the start of #" + name + ". Type @ to mention teammates or agents."
                  : "This is the start of your conversation with " + name + "."}
              </p>
            )}
            {topMessages.map((m, i) => {
              if (bot) {
                // In a 1-on-1 bot DM, any message without botId is from the person, never the bot.
                const mine = !m.botId;
                return (
                  <div
                    key={m.id}
                    className={cn("my-2.5 flex items-end gap-2.5", mine && "justify-end")}
                  >
                    {!mine && <BotAvatar name={bot.name} size={26} />}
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
              return <WorkingRow key={t.id} name={b?.name ?? "agent"} size={bot ? 24 : 28} />;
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
          <TeamComposer
            mode={bot ? "agent" : "slack"}
            room={room}
            view={view}
            user={user}
            model={bot && bot.owner === user ? bot.model : undefined}
            models={bot && bot.owner === user ? home.data?.models : undefined}
            onModel={
              bot && bot.owner === user
                ? (next) => {
                    if (next === bot.model) return;
                    setError("");
                    void api
                      .teamCommand(teamId, { kind: "configure_bot", botId: bot.id, model: next })
                      .then(() => data.refresh())
                      .catch((e) => setError(describeAuthError(e)));
                  }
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
          className="flex w-full max-w-md shrink-0 flex-col border-l bg-background max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-xl lg:w-[400px]"
        >
          <header className="flex min-h-11 shrink-0 items-center gap-2 border-b px-4 py-1.5">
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
              return <WorkingRow key={t.id} name={b?.name ?? "agent"} size={24} />;
            })}
            <div ref={threadEnd} />
          </div>
          <div className="border-t px-3 py-3">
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
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-l px-5 py-5 lg:block">
          <div className="flex flex-col items-center gap-1 pb-3 text-center">
            <BotAvatar name={bot.name} size={48} working={mainWorking.length > 0} />
            <div className="mt-1 font-semibold">@{bot.name}</div>
            <div className="text-xs text-muted-foreground">
              {bot.owner === user ? "Your agent" : ownerName(view, bot.owner) + "’s agent"}
            </div>
          </div>
          <Detail label="Job">{bot.instructions}</Detail>
          <Detail label="Model">
            <span className="font-mono text-xs">{bot.model}</span>
          </Detail>
          <Detail label="Who can message it">
            {/* Only its owner is sent the full list; anyone else knows the owner and themself. */}
            {[...new Set([bot.owner, ...bot.sharedWith, ...(bot.canDm && user ? [user] : [])])]
              .map((p) => (p === user ? "You" : ownerName(view, p)))
              .join(", ")}
          </Detail>
          <Detail label="Channels">
            {view.rooms
              .filter((r) => r.kind === "channel" && r.bots.includes(bot.id))
              .map((r) => "#" + r.name)
              .join(", ") || "None yet"}
          </Detail>
          <Detail label="Where it works">
            On the machine of whoever asks it, with their own accounts. Its replies are paid from
            the asker’s credits.
          </Detail>
          {bot.owner === user && (
            <Button variant="outline" size="sm" className="mt-3" onClick={openSettings}>
              Edit in team settings
            </Button>
          )}
        </aside>
      )}
      {adding && <ConversationDialog mode="add" roomId={id} onClose={() => setAdding(false)} />}
    </section>
  );
}

function ownerName(view: TeamView, id: string) {
  return view.members.find((m) => m.id === id)?.name ?? "a teammate";
}
function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t py-3">
      <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        {label}
      </div>
      <div className="text-ui leading-relaxed">{children}</div>
    </div>
  );
}
