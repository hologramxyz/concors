import { useEffect, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TeamContext } from "../state";
import { ids, storyTeam, view } from "../story-fixtures";
import {
  anaItems,
  anaJob,
  done,
  drivenChat,
  earlier,
  needsYou,
  paused,
  privateJob,
  proposedJob,
  reviewItems,
  samChat,
  stuck,
  taxChat,
  taxItems,
  teammates,
  traceItems,
  working,
} from "./job-fixtures";
import type { Job, JobChat, JobMessage, JobRole } from "./job-model";
import { ForkedChat, type ForkChoice } from "./fork-views";
import { ChannelComposer, ChatCard, OwnChat, type Share } from "./share-views";
import {
  JobCard,
  JobChatPanel,
  JobsSidebar,
  JobThread,
  ThreadMessage,
  ThreadReplies,
} from "./job-views";
import {
  ArtifactPanel,
  ChannelArtifacts,
  ChannelChats,
  type ChannelChat,
  type ChannelArtifact,
} from "./channel-views";

/*
 * A clickable prototype of bot jobs, watching and forking, put together from the mockup views:
 * Riley's own job in #launch moves through its states, Sam's job can be watched, pinned and
 * forked, and the bar on top jumps between states. Nothing talks to a machine or the server.
 */

type Stage = "proposed" | "working" | "needs-you" | "paused" | "stuck" | "done" | "stopped";

const bot = { kind: "bot" as const };
const anaAsk: JobMessage = {
  id: "a1",
  time: "11:02",
  text: "@scout rotate the staging keys before launch",
  author: { kind: "person", id: ids.ana, name: "Ana Lima" },
};

const say = (id: string, time: string, text: string): JobMessage => ({
  id,
  time,
  text,
  author: bot,
});

const { used: _used, ...pausedNoUse } = paused;
const stopped: Job = {
  ...pausedNoUse,
  state: "stopped",
  thread: [...paused.thread, say("x1", "11:30", "Stopped. #412 stays open as it is.")],
};

const STAGES: Record<Stage, Job> = {
  proposed: proposedJob,
  working,
  "needs-you": needsYou,
  paused,
  stuck,
  done,
  stopped,
};

const STAGE_LABELS: { value: Stage; label: string }[] = [
  { value: "proposed", label: "Proposed" },
  { value: "working", label: "Working" },
  { value: "needs-you", label: "Needs you" },
  { value: "paused", label: "Paused" },
  { value: "stuck", label: "Stuck" },
  { value: "done", label: "Done" },
  { value: "stopped", label: "Stopped" },
];

/** The job carrying on after the host answered, then finishing a moment later. */
function carryOn(job: Job, said: JobMessage, activity: string): Job {
  const { needs: _needs, used: _spent, ...rest } = job;
  return {
    ...rest,
    state: "working",
    chats: job.chats.map((chat, index) =>
      index === 0 ? { ...chat, status: "working", activity } : chat,
    ),
    thread: [...job.thread, said],
  };
}

function finish(job: Job): Job {
  return {
    ...done,
    thread: [
      ...job.thread,
      say(
        "d1",
        "11:06",
        "Done. #412 is open and reviewed, and the release notes are in Artifacts.",
      ),
    ],
  };
}

type Panel =
  | { kind: "thread"; job: string }
  | { kind: "chat"; job: string; chat: string }
  | { kind: "artifact"; id: string }
  | null;

type Tab = "messages" | "chats" | "artifacts" | "pins";

type Main = { kind: "channel" } | { kind: "fork"; id: string } | { kind: "own"; id: string };

/** A message Riley sent in #launch from the prototype, with the chat it shared. */
interface Posted {
  id: string;
  text: string;
  chat: string | null;
}

const ROOMS = ["launch", "infra", "design"];
const WATCHING = [
  { id: ids.sam, name: "Sam Okafor" },
  { id: ids.ana, name: "Ana Lima" },
];

const riley = { id: ids.you, name: "Riley Park" };
const ana = { id: ids.ana, name: "Ana Lima" };

/** #launch's artifacts besides Riley's release notes, which exist once the job is done. */
const ARTIFACTS: ChannelArtifact[] = [
  {
    id: "art-launch",
    title: "Launch post draft",
    kind: "link",
    url: "https://docs.example.com/launch-post",
    by: { kind: "person", person: ana },
    time: "11:20",
  },
  {
    id: "art-load",
    title: "Checkout load test results",
    kind: "note",
    body: "200 users against staging.\n\np95 8.4s, 37 timeouts. The slowest call is POST /tax/quote at 7.9s: it runs once per cart line instead of once per cart.",
    by: { kind: "bot", bot: "scout", for: teammates.host },
    job: { id: teammates.id, title: teammates.title },
    time: "10:52",
  },
  {
    id: "art-index",
    title: "Search index plan",
    kind: "note",
    body: "Add an index on products.tag. Filtered searches drop from 2.9s to 40ms. The migration takes about a minute on production and locks nothing.",
    by: { kind: "bot", bot: "scout", for: earlier.host },
    job: { id: earlier.id, title: earlier.title },
    time: "Yesterday",
  },
];

const RELEASE_NOTES: ChannelArtifact = {
  id: "art-notes",
  title: "2.4 release notes",
  kind: "note",
  body: "Faster checkout: tax is quoted once per cart.\nSearch filters by tag, price and stock.\nThe docs site moves to 2.4 with the app.",
  by: { kind: "bot", bot: "scout", for: riley },
  job: { id: needsYou.id, title: needsYou.title },
  time: "11:06",
};

interface Fork {
  chat: JobChat;
  source: JobChat;
  host: Job["host"];
  choice: ForkChoice;
  project: string;
}

const ITEMS: Record<string, typeof drivenChat> = {
  "chat-1": drivenChat,
  "chat-2": reviewItems,
  "chat-3": samChat,
  "chat-8": traceItems,
  "chat-9": anaItems,
  "chat-tax": taxItems,
};

const anaSays: JobMessage = {
  id: "a0",
  time: "10:55",
  text: "I’ll draft the launch post, watch along if you like",
  author: { kind: "person", id: ids.ana, name: "Ana Lima" },
};

export function JobsPrototype({ openThread = true }: { openThread?: boolean }) {
  const [mine, setMine] = useState<Job>(needsYou);
  const [panel, setPanel] = useState<Panel>(
    openThread ? { kind: "thread", job: needsYou.id } : null,
  );
  const [cameFromThread, setCameFromThread] = useState(openThread);
  const [forks, setForks] = useState<Fork[]>([]);
  const [main, setMain] = useState<Main>({ kind: "channel" });
  const [shares, setShares] = useState<Record<string, { room: string; stopped: boolean }>>({});
  const [posted, setPosted] = useState<Posted[]>([]);
  const [saved, setSaved] = useState<Set<string>>(new Set(["chat-8"]));
  const [tab, setTab] = useState<Tab>("messages");
  const [dark, setDark] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // A message you send lands at the bottom, and the channel follows it there.
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [posted.length]);

  const jobs: Record<string, { job: Job; role: JobRole }> = {
    [mine.id]: { job: mine, role: "host" },
    [teammates.id]: { job: teammates, role: "viewer" },
    [earlier.id]: { job: earlier, role: "viewer" },
    [anaJob.id]: { job: anaJob, role: "viewer" },
  };
  const jobOfChat = (chatId: string) =>
    Object.values(jobs).find(({ job }) => job.chats.some((chat) => chat.id === chatId));

  const show = (job: Job, then?: Job) => {
    clearTimeout(timer.current);
    setMine(job);
    if (then) timer.current = setTimeout(() => setMine(then), 3000);
  };
  const jump = (next: Stage) => {
    show(STAGES[next]);
    setMain({ kind: "channel" });
    setPanel({ kind: "thread", job: STAGES[next].id });
  };
  const answer = (said: string, activity: string) => {
    const next = carryOn(mine, say("y" + mine.thread.length, "10:33", said), activity);
    show(next, finish(next));
  };
  const actions = {
    onStart: () => {
      show(working);
    },
    onAllow: () =>
      answer(
        "Thanks. Running the dry run, then I’ll open the pull request.",
        "Running pnpm publish --dry-run",
      ),
    onDecline: () =>
      answer(
        "Skipping the dry run. Opening the pull request without it.",
        "Opening the pull request",
      ),
    onContinue: () =>
      answer("Continuing: fixing the broken link in the changelog.", "Fixing the changelog link"),
    onStop: () => {
      show(stopped);
    },
  };

  const openChat = (chatId: string, fromThread: boolean) => {
    const owner = jobOfChat(chatId);
    if (!owner) return;
    setCameFromThread(fromThread);
    setPanel({ kind: "chat", job: owner.job.id, chat: chatId });
  };

  const fork = (source: JobChat, host: Job["host"], choice: ForkChoice) => {
    const id = `fork-${forks.length + 1}`;
    const project =
      choice.project?.name ?? (source.repo ?? "").split("/").pop() ?? source.repo ?? "project";
    const chat: JobChat = {
      ...source,
      id,
      name: `${source.name} (fork)`,
      provider: choice.agent,
      status: "idle",
      machine: choice.machine.name,
      activity: "",
    };
    setForks([...forks, { chat, source, host, choice, project }]);
    setMain({ kind: "fork", id });
    setPanel(null);
  };

  const savedChats = [...saved].flatMap((chatId) => {
    const owner = jobOfChat(chatId);
    const chat = owner?.job.chats.find((c) => c.id === chatId);
    return owner && chat ? [{ chat, host: owner.job.host, saved: true }] : [];
  });
  const anaChat = anaJob.chats[0];
  const channelChats = [
    {
      room: "launch",
      chats: [
        ...(anaChat && !saved.has(anaChat.id) ? [{ chat: anaChat, host: anaJob.host }] : []),
        ...savedChats,
      ],
    },
  ];

  const current = main.kind === "fork" ? forks.find((f) => f.chat.id === main.id) : undefined;
  const ownOpen = main.kind === "own" && main.id === taxChat.id;
  const selected =
    current?.chat.id ??
    (ownOpen ? taxChat.id : undefined) ??
    (panel?.kind === "chat" ? panel.chat : panel?.kind === "thread" ? panel.job : "launch");
  const open = panel && panel.kind !== "artifact" ? jobs[panel.job] : undefined;
  const artifacts = [...(mine.state === "done" ? [RELEASE_NOTES] : []), ...ARTIFACTS];
  const artifact =
    panel?.kind === "artifact" ? artifacts.find((a) => a.id === panel.id) : undefined;
  const openJob = (id: string) => {
    setMain({ kind: "channel" });
    setPanel({ kind: "thread", job: id });
  };

  // Riley's own chats: the one started by hand, the job's chats on this machine, and forks.
  const ownChats = [
    { chat: taxChat, project: "checkout" },
    ...mine.chats.map((chat) => ({ chat, project: "website" })),
    ...forks.map(({ chat, project }) => ({ chat, project })),
  ];
  const sharing = (chatId: string) => {
    const share = shares[chatId];
    return share && !share.stopped ? { room: share.room, watching: WATCHING } : null;
  };
  const share = (chatId: string, { room, note }: Share) => {
    setShares({ ...shares, [chatId]: { room, stopped: false } });
    if (room === "launch")
      setPosted([...posted, { id: `post-${posted.length + 1}`, text: note, chat: chatId }]);
  };
  const stopSharing = (chatId: string) => {
    const current = shares[chatId];
    if (current) setShares({ ...shares, [chatId]: { ...current, stopped: true } });
  };
  const openOwn = (chatId: string) => {
    if (forks.some((f) => f.chat.id === chatId)) setMain({ kind: "fork", id: chatId });
    else if (chatId === taxChat.id) setMain({ kind: "own", id: chatId });
    else return openChat(chatId, false);
    setPanel(null);
  };
  // What the channel's + offers: your chats the channel can't already see. A job's chats are
  // in its thread, and a chat shared here once is in its message.
  const shareable = ownChats.filter(
    ({ chat }) => !mine.chats.some((c) => c.id === chat.id) && !sharing(chat.id),
  );
  const ownChat = (chatId: string) => ownChats.find(({ chat }) => chat.id === chatId)?.chat;
  const sharedInLaunch = ownChats.filter(
    ({ chat }) => shares[chat.id]?.room === "launch" && !shares[chat.id]?.stopped,
  );
  const chatItems: ChannelChat[] = [
    { kind: "job", job: mine, role: "host" },
    { kind: "job", job: teammates, role: "viewer" },
    { kind: "job", job: privateJob, role: "none" },
    ...(anaChat
      ? [
          {
            kind: "chat" as const,
            chat: anaChat,
            host: anaJob.host,
            viewer: true,
            onOpen: () => openChat(anaChat.id, false),
          },
        ]
      : []),
    ...sharedInLaunch.map(({ chat }) => ({
      kind: "chat" as const,
      chat,
      host: riley,
      viewer: false,
      onOpen: () => openOwn(chat.id),
    })),
    { kind: "job", job: earlier, role: "viewer" },
  ];

  return (
    <TeamContext.Provider value={storyTeam()}>
      <div className="flex h-dvh w-full min-w-[1200px] flex-col bg-canvas text-fg-primary">
        <div
          role="toolbar"
          aria-label="Prototype"
          className="flex shrink-0 items-center gap-ds-3 border-b border-border-subtle bg-surface px-ds-4 py-ds-2 text-xs text-fg-secondary"
        >
          <span className="font-medium text-fg-primary">Prototype</span>
          <span>Riley’s job</span>
          <SegmentedControl
            aria-label="Riley’s job"
            options={STAGE_LABELS}
            // The bar follows the job, which also moves on its own after an answer.
            value={mine.state as Stage}
            onValueChange={jump}
          />
          <span className="ml-auto">You are Riley. Sam and Ana are teammates in #launch.</span>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={dark ? "Light" : "Dark"}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun /> : <Moon />}
          </Button>
        </div>
        <div className="flex min-h-0 flex-1">
          <JobsSidebar
            jobs={[
              { job: mine, role: "host" },
              { job: teammates, role: "viewer" },
            ]}
            channelChats={channelChats}
            selected={selected}
            forks={[
              {
                chat: taxChat,
                project: "checkout",
                ...(sharing(taxChat.id) ? { shared: shares[taxChat.id]?.room ?? "" } : {}),
              },
              ...forks.map(({ chat, project, host }) => ({
                chat,
                project,
                from: host,
                ...(sharing(chat.id) ? { shared: shares[chat.id]?.room ?? "" } : {}),
              })),
            ]}
            onSelect={(target) => {
              if (target.kind === "job") {
                setMain({ kind: "channel" });
                setPanel({ kind: "thread", job: target.id });
              } else if (target.kind === "chat") {
                setMain({ kind: "channel" });
                openChat(target.id, false);
              } else if (target.kind === "own") {
                openOwn(target.id);
              } else if (target.kind === "room") {
                setMain({ kind: "channel" });
              }
            }}
          />
          <main className="flex min-w-0 flex-1 bg-surface">
            {ownOpen ? (
              <OwnChat
                chat={taxChat}
                project="checkout"
                items={taxItems}
                rooms={ROOMS}
                sharing={sharing(taxChat.id)}
                onShare={(next) => share(taxChat.id, next)}
                onStop={() => stopSharing(taxChat.id)}
              />
            ) : current ? (
              <ForkedChat
                key={current.chat.id}
                chat={current.source}
                host={current.host}
                choice={current.choice}
              />
            ) : (
              <Tabs
                value={tab}
                onValueChange={(next) => setTab(next as Tab)}
                aria-label="#launch"
                className="flex min-w-0 flex-1 flex-col gap-0"
              >
                {/* As Slack's channel tabs: the conversation, then what the channel made. */}
                <header className="flex shrink-0 flex-col px-ds-4 pt-ds-2">
                  <h2 className="flex h-9 items-center ds-page-title"># launch</h2>
                  <TabsList aria-label="#launch">
                    <TabsTrigger value="messages">Messages</TabsTrigger>
                    <TabsTrigger value="chats">Chats</TabsTrigger>
                    <TabsTrigger value="artifacts">Artifacts</TabsTrigger>
                    <TabsTrigger value="pins">Pins</TabsTrigger>
                  </TabsList>
                </header>
                <TabsContent value="messages" className="flex min-h-0 flex-1 flex-col">
                  <div
                    ref={log}
                    role="log"
                    aria-label="Messages"
                    tabIndex={0}
                    className="flex min-h-0 flex-1 flex-col gap-ds-2 overflow-y-auto px-ds-2 py-ds-3"
                  >
                    <ThreadMessage
                      message={mine.thread[0] ?? say("m1", "10:00", "")}
                      job={mine}
                      view={view}
                    >
                      <div className="mt-ds-2">
                        <JobCard job={mine} role="host" onOpen={() => openJob(mine.id)} />
                      </div>
                      <ThreadReplies job={mine} onOpen={() => openJob(mine.id)} />
                    </ThreadMessage>
                    <ThreadMessage
                      message={teammates.thread[0] ?? say("t1", "10:40", "")}
                      job={teammates}
                      view={view}
                    >
                      <div className="mt-ds-2">
                        <JobCard
                          job={teammates}
                          role="viewer"
                          onOpen={() => openJob(teammates.id)}
                        />
                      </div>
                      <ThreadReplies job={teammates} onOpen={() => openJob(teammates.id)} />
                    </ThreadMessage>
                    {anaChat && (
                      <ThreadMessage message={anaSays} job={anaJob} view={view}>
                        <div className="mt-ds-2">
                          <ChatCard
                            chat={anaChat}
                            host={anaJob.host}
                            viewer
                            onOpen={() => openChat(anaChat.id, false)}
                          />
                        </div>
                      </ThreadMessage>
                    )}
                    <ThreadMessage message={anaAsk} job={privateJob} view={view}>
                      <div className="mt-ds-2">
                        <JobCard job={privateJob} role="none" />
                      </div>
                    </ThreadMessage>
                    {posted.map((post) => {
                      const chat = post.chat ? ownChat(post.chat) : undefined;
                      return (
                        <ThreadMessage
                          key={post.id}
                          message={{
                            id: post.id,
                            time: "11:40",
                            text: post.text,
                            author: { kind: "person", ...riley },
                          }}
                          job={mine}
                          view={view}
                        >
                          {chat && (
                            <div className="mt-ds-2">
                              <ChatCard
                                chat={chat}
                                host={riley}
                                viewer={false}
                                stopped={!!shares[chat.id]?.stopped}
                                onOpen={() => openOwn(chat.id)}
                              />
                            </div>
                          )}
                        </ThreadMessage>
                      );
                    })}
                  </div>
                  <div className="px-ds-gutter pb-ds-group">
                    <ChannelComposer
                      room="launch"
                      chats={shareable}
                      onSend={({ text, chat }) => {
                        if (chat) share(chat.id, { room: "launch", note: text });
                        else
                          setPosted([
                            ...posted,
                            { id: `post-${posted.length + 1}`, text, chat: null },
                          ]);
                      }}
                    />
                  </div>
                </TabsContent>
                <TabsContent value="chats" className="min-h-0 flex-1 overflow-y-auto px-ds-2">
                  <ChannelChats items={chatItems} onOpenJob={(job) => openJob(job.id)} />
                </TabsContent>
                <TabsContent value="artifacts" className="min-h-0 flex-1 overflow-y-auto px-ds-2">
                  <ChannelArtifacts
                    artifacts={artifacts}
                    onOpen={(a) => setPanel({ kind: "artifact", id: a.id })}
                    onOpenJob={openJob}
                  />
                </TabsContent>
                <TabsContent
                  value="pins"
                  className="min-h-0 flex-1 overflow-y-auto px-ds-2 py-ds-3"
                >
                  {/* Pinned for the channel, as today: Riley pinned the release request. */}
                  <ThreadMessage
                    message={mine.thread[0] ?? say("m1", "10:00", "")}
                    job={mine}
                    view={view}
                  >
                    <div className="mt-ds-2">
                      <JobCard job={mine} role="host" onOpen={() => openJob(mine.id)} />
                    </div>
                    <ThreadReplies job={mine} onOpen={() => openJob(mine.id)} />
                  </ThreadMessage>
                </TabsContent>
              </Tabs>
            )}
            {open && panel?.kind === "thread" && (
              <JobThread
                key={open.job.id}
                job={open.job}
                role={open.role}
                view={view}
                onClose={() => setPanel(null)}
                onOpenChat={(chat) => openChat(chat.id, true)}
                onOpenOutput={(output) => {
                  if (output.kind === "artifact" && output.title === RELEASE_NOTES.title)
                    setPanel({ kind: "artifact", id: RELEASE_NOTES.id });
                }}
                actions={actions}
              />
            )}
            {open &&
              panel?.kind === "chat" &&
              (() => {
                const chat = open.job.chats.find((c) => c.id === panel.chat);
                if (!chat) return null;
                return (
                  <JobChatPanel
                    key={chat.id}
                    job={open.job}
                    chat={chat}
                    items={ITEMS[chat.id] ?? []}
                    role={open.role}
                    saved={saved.has(chat.id)}
                    onClose={() =>
                      setPanel(cameFromThread ? { kind: "thread", job: open.job.id } : null)
                    }
                    onFork={(choice) => fork(chat, open.job.host, choice)}
                    onSaveChange={(on) => {
                      const next = new Set(saved);
                      if (on) next.add(chat.id);
                      else next.delete(chat.id);
                      setSaved(next);
                    }}
                  />
                );
              })()}
            {artifact && (
              <ArtifactPanel
                key={artifact.id}
                artifact={artifact}
                room="launch"
                onClose={() => setPanel(null)}
                onOpenJob={openJob}
              />
            )}
          </main>
        </div>
      </div>
    </TeamContext.Provider>
  );
}
