import { useContext, useEffect, useRef, useState } from "react";
import type { TeamView } from "@concors/api-client";
import type { WorkspaceSnapshot } from "@concors/protocol";
import { Hash, Info, UserPlus } from "lucide-react";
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
import { ConversationDialog } from "./forms";
import { workspaceContext } from "./machine";
import { runOnce, runsHere } from "./actions";
import { AuthorAvatar, MentionText, TeamHeader } from "./parts";
import { authorOf, roomName, shortTime, useTeam } from "./state";

/**
 * A channel or direct message, read like chat. A bot's results arrive as small links under its
 * reply. What it asks of the sender's machine runs there by itself and shows only to the sender.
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
    [projectId, setProjectId] = useState(() => lastProject(machine)),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [adding, setAdding] = useState(false),
    [details, setDetails] = useState(true);
  const retry = useRef({ id: crypto.randomUUID(), key: "" });
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const i = setInterval(() => {
      if (document.visibilityState === "visible") void thread.resource.load(0, true);
    }, 2500);
    return () => clearInterval(i);
  }, [thread.resource]);
  const messages = thread.data?.messages ?? [];
  const lastAt = messages.at(-1)?.createdAt ?? room?.lastAt ?? null;
  // A machine action is drawn once, under the message that asked for it; the receipt that
  // follows points back at it but only needs its text.
  const actionHome = new Map<string, string>();
  for (const m of messages)
    for (const c of m.cards)
      if (c.kind === "action" && !actionHome.has(c.id)) actionHome.set(c.id, m.id);
  const cardsOf = (m: (typeof messages)[number]) =>
    m.cards.filter((c) => c.kind !== "action" || actionHome.get(c.id) === m.id);
  useEffect(() => markSeen(id, lastAt), [id, lastAt, markSeen]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, thread.data?.turns.length]);
  // The room sees its own requests sooner than the team view does; the runner keeps them to one.
  const roomActions = thread.data?.actions;
  useEffect(() => {
    for (const action of roomActions ?? [])
      if (runsHere(action, machine, workspace, conn))
        runOnce(action, machine, conn, () => thread.refresh());
  }, [roomActions, conn, machine, workspace, thread]);
  if (!room) return <p className="p-6 text-muted-foreground">This conversation is unavailable.</p>;
  const project = workspace?.projects.find((p) => p.id === projectId);
  const bot = room.kind === "dm" ? view.bots.find((b) => room.bots.includes(b.id)) : undefined;
  const name = roomName(room, view, user);
  const send = async () => {
    if (!draft.trim() || pending) return;
    const binding = project
      ? { machine, project: project.id, layout: workspaceContext(project) }
      : null;
    const key = JSON.stringify([draft, binding]);
    if (key !== retry.current.key) retry.current = { key, id: crypto.randomUUID() };
    setPending(true);
    setError("");
    try {
      await api.sendTeamMessage(teamId, id, { id: retry.current.id, text: draft, binding });
      setDraft("");
      retry.current.key = "";
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setPending(false);
      await Promise.all([thread.refresh(), data.refresh(), home.refresh()]);
    }
  };
  const cardProps = {
    view,
    actions: thread.data?.actions ?? [],
    machine,
    workspace,
    connection: conn,
    onSettled: () => Promise.all([thread.refresh(), data.refresh()]),
  };
  const working = (thread.data?.turns ?? []).filter((t) => t.status === "reserved");
  const people = view.members.filter((m) => room.people.includes(m.id));
  const bots = view.bots.filter((b) => room.bots.includes(b.id));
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
  const typing = working.map((t) => {
    const b = view.bots.find((x) => x.id === t.botId);
    return (
      <div key={t.id} className="flex items-center gap-3 px-2 py-1.5" aria-live="polite">
        <BotAvatar name={b?.name ?? "bot"} size={bot ? 26 : 32} />
        <span className="text-ui text-muted-foreground">@{b?.name} is working</span>
        <span className="flex gap-1" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="size-1.5 animate-pulse rounded-full bg-muted-foreground"
              style={{ animationDelay: i * 0.2 + "s" }}
            />
          ))}
        </span>
      </div>
    );
  });
  return (
    <section className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">
        {header}
        <div role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-3xl px-3 py-4 sm:px-6 sm:py-5">
            {bot && (
              <div className="flex flex-col items-center gap-2 pt-4 pb-6 text-center">
                <BotAvatar name={bot.name} size={56} />
                <div className="text-lg font-semibold">@{bot.name}</div>
                <p className="max-w-md text-ui text-muted-foreground">{bot.instructions}</p>
              </div>
            )}
            {!messages.length && !bot && (
              <p className="py-10 text-center text-ui text-muted-foreground">
                {room.kind === "channel"
                  ? "This is the start of #" +
                    name +
                    ". Mention an agent with @ to ask it something."
                  : "This is the start of your conversation with " + name + "."}
              </p>
            )}
            {messages.map((m, i) => {
              const author = authorOf(view, m);
              const previous = messages[i - 1];
              // In a 1-on-1 bot DM, any message without botId is from the person, never the bot.
              const mine = bot ? !m.botId : !m.botId && m.userId === user;
              if (bot)
                return (
                  <div
                    key={m.id}
                    className={cn("my-2 flex items-end gap-2.5", mine && "justify-end")}
                  >
                    {!mine && <BotAvatar name={bot.name} size={26} />}
                    <div
                      className={cn("flex max-w-[78%] min-w-0 flex-col gap-2", mine && "items-end")}
                    >
                      {m.text && (
                        <div
                          className={cn(
                            "rounded-2xl px-3.5 py-2 text-[14.5px] leading-relaxed break-words whitespace-pre-wrap",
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
              // Messages from the same author a few minutes apart read as one block.
              const grouped =
                !!previous &&
                previous.botId === m.botId &&
                previous.userId === m.userId &&
                Date.parse(m.createdAt) - Date.parse(previous.createdAt) < 5 * 60_000;
              return (
                <article
                  key={m.id}
                  className={cn(
                    "flex gap-3 rounded-lg px-2 hover:bg-muted/30",
                    grouped ? "py-0.5" : "mt-2 py-1.5",
                  )}
                >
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
                          <span className="rounded bg-muted px-1 py-px text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Agent
                          </span>
                        )}
                        <time className="text-xs text-muted-foreground">
                          {shortTime(m.createdAt)}
                        </time>
                      </header>
                    )}
                    {m.text && (
                      <p className="text-[14.5px] leading-relaxed break-words whitespace-pre-wrap">
                        <MentionText text={m.text} view={view} />
                      </p>
                    )}
                    <MessageCards cards={cardsOf(m)} {...cardProps} />
                  </div>
                </article>
              );
            })}
            {typing}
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
            room={room}
            view={view}
            user={user}
            projects={workspace?.projects ?? []}
            project={project}
            onProject={(id) => {
              setProjectId(id);
              rememberProject(machine, id);
            }}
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
            onSend={() => void send()}
            placeholder={
              bot
                ? "Message @" + bot.name
                : room.kind === "channel"
                  ? "Message #" + name + " · @ an agent to ask it"
                  : "Message " + name
            }
          />
        </div>
      </div>
      {bot && details && (
        <aside className="hidden w-72 shrink-0 overflow-y-auto border-l px-5 py-5 lg:block">
          <div className="flex flex-col items-center gap-1 pb-3 text-center">
            <BotAvatar name={bot.name} size={48} />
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
            On the machine of whoever asks it, in the workspace they pick, with their own accounts.
            Its replies are paid from the asker’s credits.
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
  return view.members.find((m) => m.id === id)?.name ?? "A teammate";
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-t py-3">
      <div className="mb-1 text-xs font-medium text-muted-foreground">{label}</div>
      <div className="text-ui leading-relaxed">{children}</div>
    </div>
  );
}

// The workspace last picked for bots on this machine is picked again next time.
const projectKey = (machine: string) => "concors:team-workspace:" + machine;
function lastProject(machine: string) {
  try {
    return localStorage.getItem(projectKey(machine)) ?? "";
  } catch {
    return "";
  }
}
function rememberProject(machine: string, id: string) {
  try {
    if (id) localStorage.setItem(projectKey(machine), id);
    else localStorage.removeItem(projectKey(machine));
  } catch {
    // Without storage the choice lasts until the conversation closes.
  }
}
