import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  FileText,
  GitBranch,
  GitPullRequest,
  Hash,
  Lock,
  MessagesSquare,
  Bookmark,
  BookmarkCheck,
  SquareTerminal,
  Users,
} from "lucide-react";
import { agentProviderName } from "@concors/protocol";
import type { TeamView } from "@concors/api-client";
import { cn } from "cn";
import { timelineView } from "@/agents/thinking";
import { TimelineItem } from "@/agents/timeline-item";
import { Button } from "@/components/ui/button";
import { ComposerShell } from "@/components/ui/composer-shell";
import { CountMark } from "@/components/ui/count-mark";
import { SidePanel, SidePanelClose, SidePanelTitle } from "@/components/ui/side-panel";
import { SidebarItem } from "@/components/ui/sidebar-item";
import { StatusMark, type Status } from "@/components/ui/status-mark";
import { WorkLine, WorkLines, type WorkState } from "@/components/ui/work-line";
import { NeedsYouPill } from "@/personal/needs-you-pill";
import { ReviewActions } from "@/personal/task-responses";
import { SidebarSection } from "@/components/sidebar-section";
import { BotAvatar, PersonAvatar } from "../avatars";
import { AuthorAvatar, MentionText } from "../parts";
import type { drivenChat } from "./job-fixtures";
import { ChatIcon, chip } from "./job-parts";
import { ForkButton, type ForkChoice } from "./fork-views";
import {
  firstName,
  jobIsLive,
  jobStateLabel,
  type Job,
  type JobChat,
  type JobMessage,
  type JobOutput,
  type JobRole,
} from "./job-model";

/*
 * Mockup views for bot jobs. A job lives in the channel thread that asked for it: the bot's
 * replies are its log, a short summary is pinned at the top and what needs the host is pinned
 * above the composer. They take plain props so the design can be judged in Storybook before the
 * job record, the bot's loop and watch tokens exist (see docs/bots-chats-and-channels.md).
 */

const TONE: Record<WorkState, string> = {
  neutral: "text-fg-secondary",
  success: "text-status-success",
  danger: "text-status-danger",
  attention:
    "inline-flex h-ds-5 items-center rounded-ds-pill bg-attention px-ds-2 font-medium text-on-attention",
};

function StateText({
  job,
  role,
  quiet = false,
  className,
}: {
  job: Job;
  role: JobRole;
  /** Neutral even when it needs the person, because the request itself is in view. */
  quiet?: boolean;
  className?: string;
}) {
  const { text, tone } = jobStateLabel(job, role);
  return (
    <span
      data-job-state={job.state}
      className={cn(
        "shrink-0 text-xs",
        TONE[quiet && tone === "attention" ? "neutral" : tone],
        className,
      )}
    >
      {text}
    </span>
  );
}

function jobMark(job: Job, role: JobRole): Status {
  if (job.state === "done") return "done";
  if (job.state === "stuck") return "failed";
  if ((job.state === "needs-you" || job.state === "paused") && role === "host") return "needs-you";
  return "working";
}

/**
 * The job under the bot's message in a channel: one line for the job, then a quiet line for each
 * chat it drives. It opens the job's thread. Someone without access sees that a private job
 * exists, and whose it is.
 */
export function JobCard({ job, role, onOpen }: { job: Job; role: JobRole; onOpen?: () => void }) {
  if (role === "none")
    return (
      <div data-job-card="private" className={cn(chip, "hover:bg-fill-control")}>
        <Lock aria-hidden="true" className="size-ds-icon-xs shrink-0 text-fg-secondary" />
        <span className="truncate font-medium">Private job</span>
        <PersonAvatar id={job.host.id} name={job.host.name} size={16} />
        <span className="shrink-0 text-xs text-fg-secondary">{job.host.name}</span>
      </div>
    );
  return (
    <div className="flex flex-col items-start gap-ds-1">
      <button type="button" data-job-card={job.state} className={chip} onClick={onOpen}>
        <BotAvatar name={job.bot.name} />
        <span className="truncate font-medium">{job.title}</span>
        <StateText job={job} role={role} />
        {role === "viewer" && (
          <span className="flex shrink-0 items-center gap-ds-1 text-xs text-fg-secondary">
            <PersonAvatar id={job.host.id} name={job.host.name} size={16} />
            {firstName(job.host)}
          </span>
        )}
        <ChevronRight aria-hidden="true" className="size-ds-icon-xs shrink-0 text-fg-secondary" />
      </button>
      {!!job.chats.length && (
        <WorkLines>
          {job.chats.map((chat) => (
            <WorkLine
              key={chat.id}
              icon={<SquareTerminal />}
              label="Chat"
              subject={chat.name}
              meta={chat.activity}
              state=""
              // The job's line already says it needs the host: one yellow per message.
              tone={chat.status === "failed" ? "danger" : "neutral"}
            />
          ))}
        </WorkLines>
      )}
    </div>
  );
}

function DoneWhen({ job }: { job: Job }) {
  return (
    <ul aria-label="Done when" className="flex flex-col gap-ds-1">
      {job.doneWhen.map((item) => (
        <li key={item.text} className="flex items-start gap-ds-2 text-ui">
          {item.met ? (
            <Check
              aria-label="Met"
              className="mt-[3px] size-ds-icon-sm shrink-0 text-status-success"
            />
          ) : (
            <Circle
              aria-label="Not yet"
              className="mt-[3px] size-ds-icon-sm shrink-0 text-fg-secondary"
            />
          )}
          <span className={item.met ? "text-fg-secondary" : "text-fg-primary"}>{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The bot's reply before it starts: what done means. Only the person who asked can start or
 * change it; everyone else reads it. There is no cost estimate: the chats run on the host's own
 * subscription, and the bot's own steps are capped quietly (see Paused).
 */
export function JobProposal({
  job,
  role,
  onStart,
}: {
  job: Job;
  role: JobRole;
  onStart?: (() => void) | undefined;
}) {
  return (
    <div data-job-proposal="" className="mt-ds-2 flex flex-col gap-ds-3">
      <section aria-label="Done when" className="flex flex-col gap-ds-2">
        <h3 className="text-xs font-medium text-fg-secondary">Done when</h3>
        <DoneWhen job={job} />
      </section>
      {role === "host" && (
        <div className="flex gap-ds-2">
          <Button size="sm" onClick={onStart}>
            Start
          </Button>
          <Button size="sm" variant="secondary">
            Edit
          </Button>
        </div>
      )}
    </div>
  );
}

const OUTPUT_ICON = {
  branch: <GitBranch />,
  pr: <GitPullRequest />,
  artifact: <FileText />,
} as const;

/** What the job made, first: a branch, a pull request with its size, a saved artifact. */
function Output({ output, onOpen }: { output: JobOutput; onOpen?: (() => void) | undefined }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-job-output={output.kind}
      className={cn(chip, "[&_svg]:size-ds-icon-xs [&_svg]:shrink-0 [&_svg]:text-fg-secondary")}
    >
      {OUTPUT_ICON[output.kind]}
      {output.kind === "branch" && (
        <span className="truncate font-mono text-xs">{output.name}</span>
      )}
      {output.kind === "pr" && (
        <>
          <span className="truncate font-medium">
            #{output.number} {output.title}
          </span>
          <span className="shrink-0 text-xs text-status-success tabular-nums">+{output.added}</span>
          <span className="shrink-0 text-xs text-status-danger tabular-nums">
            −{output.removed}
          </span>
        </>
      )}
      {output.kind === "artifact" && <span className="truncate font-medium">{output.title}</span>}
    </button>
  );
}

/**
 * The job at a glance, pinned at the top of its thread: its state and progress (the done-when
 * list opens from the count), what it made, and the chats it drives with what each is doing now.
 */
function JobSummary({
  job,
  role,
  onOpenChat,
  onOpenOutput,
}: {
  job: Job;
  role: JobRole;
  onOpenChat?: ((chat: JobChat) => void) | undefined;
  onOpenOutput?: ((output: JobOutput) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const met = job.doneWhen.filter((item) => item.met).length;
  return (
    <div data-job-summary="" className="flex flex-col gap-ds-3 px-ds-gutter pt-ds-group pb-ds-2">
      <div className="flex flex-wrap items-center gap-x-ds-3 gap-y-ds-1 text-xs text-fg-secondary">
        {/* The request is pinned above the composer with its own pill: one yellow per thread. */}
        <StateText job={job} role={role} quiet={!!job.needs || !!job.used} />
        <button
          type="button"
          aria-expanded={open}
          className="flex items-center gap-ds-1 rounded-ds-sm outline-none hover:text-fg-primary focus-visible:ring-1 focus-visible:ring-focus"
          onClick={() => setOpen(!open)}
        >
          {met} of {job.doneWhen.length} done
          <ChevronDown
            aria-hidden="true"
            className={cn("size-ds-icon-xs transition-transform", open && "rotate-180")}
          />
        </button>
        <span className="flex items-center gap-ds-1">
          <PersonAvatar id={job.host.id} name={job.host.name} size={16} />
          {role === "host" ? "Your machine" : `${firstName(job.host)}’s machine`}
        </span>
      </div>
      {open && <DoneWhen job={job} />}
      {!!job.outputs.length && (
        <div aria-label="Made so far" role="group" className="flex flex-wrap gap-ds-2">
          {job.outputs.map((output) => (
            <Output
              key={output.kind + JSON.stringify(output)}
              output={output}
              onOpen={onOpenOutput && (() => onOpenOutput(output))}
            />
          ))}
        </div>
      )}
      <div aria-label="Chats" role="group" className="-mx-ds-2 flex flex-col">
        {job.chats.map((chat) => (
          <button
            key={chat.id}
            type="button"
            data-job-chat={chat.status}
            className="flex min-h-(--ds-size-row) items-center gap-ds-2 rounded-ds-sm px-ds-2 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
            onClick={() => onOpenChat?.(chat)}
          >
            <ChatIcon chat={chat} />
            <span className="shrink-0 font-medium">{chat.name}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-fg-secondary">
              {chat.activity}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-ds-icon-xs shrink-0 text-fg-secondary"
            />
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Under a job's request in the channel: who is in its thread, then the count, as Slack shows a
 * thread. The bot, the host and everyone who replied, once each.
 */
export function ThreadReplies({ job, onOpen }: { job: Job; onOpen?: () => void }) {
  const replies = job.thread.slice(1);
  if (!replies.length) return null;
  const people = [
    ...new Map(
      replies.map((m) => [m.author.kind === "bot" ? "bot" : m.author.id, m.author] as const),
    ).values(),
  ];
  return (
    <button
      type="button"
      data-thread-replies=""
      className="mt-ds-1 -ml-ds-1 flex items-center gap-ds-2 rounded-ds-md px-ds-1 py-0.5 text-xs font-medium text-fg-primary outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
      onClick={onOpen}
    >
      <span className="flex items-center gap-0.5">
        {people.map((author) =>
          author.kind === "bot" ? (
            <BotAvatar key="bot" name={job.bot.name} size={20} />
          ) : (
            <PersonAvatar key={author.id} id={author.id} name={author.name} size={20} />
          ),
        )}
      </span>
      {replies.length === 1 ? "1 reply" : `${replies.length} replies`}
    </button>
  );
}

/** A message in the job's thread, laid out as a channel's. */
export function ThreadMessage({
  message,
  job,
  view,
  children,
}: {
  message: JobMessage;
  job: Pick<Job, "bot">;
  view: TeamView;
  children?: ReactNode;
}) {
  const { author } = message;
  return (
    <article className="selectable relative grid grid-cols-[28px_minmax(0,1fr)] items-start gap-x-ds-2 rounded-ds-md px-ds-2 py-ds-1 hover:bg-fill-hover">
      <div className="flex justify-center pt-0.5">
        <AuthorAvatar
          author={
            author.kind === "bot"
              ? { kind: "bot", id: job.bot.id, name: job.bot.name, appearance: null }
              : { kind: "person", id: author.id, name: author.name, image: null }
          }
          size={28}
        />
      </div>
      <div className="min-w-0">
        <header className="flex min-w-0 items-baseline gap-ds-2 text-ui leading-[20px]">
          <span className="truncate font-bold">
            {author.kind === "bot" ? `@${job.bot.name}` : author.name}
          </span>
          {author.kind === "bot" && (
            <span className="rounded-ds-sm bg-fill-control px-ds-1 text-xs font-medium text-fg-secondary">
              Bot
            </span>
          )}
          <time className="shrink-0 text-xs text-fg-secondary">{message.time}</time>
        </header>
        <div className="text-ui leading-[24px] break-words">
          <MentionText text={message.text} view={view} />
        </div>
        {children}
      </div>
    </article>
  );
}

/** What the host can do from the job's thread; the mockup wires them in the prototype. */
export interface JobActions {
  onStart?: () => void;
  onAllow?: () => void;
  onDecline?: () => void;
  onContinue?: () => void;
  onStop?: () => void;
}

/**
 * What waits on the host, pinned above the composer and answered in place. It is laid out as the
 * Tasks review (personal/overview-review.tsx): the pill, the chat with its provider, machine and
 * wait, the request as the most prominent words, why, the command, then the chat's own one-time
 * choices with the primary last. In the app this renders ReviewRequest for the chat's pending.
 */
function NeedsYou({
  job,
  onOpenChat,
  actions,
}: {
  job: Job;
  onOpenChat?: ((chat: JobChat) => void) | undefined;
  actions: JobActions;
}) {
  const needs = job.needs;
  const chat = job.chats.find((item) => item.name === needs?.chat);
  if (!needs || !chat) return null;
  const open = () => onOpenChat?.(chat);
  return (
    <section
      aria-label="Needs you"
      data-job-needs-you=""
      className="flex flex-col gap-ds-4 rounded-ds-xl ds-floating px-ds-6 pt-ds-6 text-fg-primary"
    >
      <span role="status" className="flex items-center text-ui">
        <NeedsYouPill />
      </span>
      <div className="flex flex-col gap-ds-2">
        <p className="flex min-w-0 flex-wrap items-baseline gap-x-ds-3 text-xs text-fg-secondary">
          <button
            type="button"
            role="link"
            onClick={open}
            className="min-w-0 rounded-ds-sm text-left wrap-anywhere underline-offset-2 outline-none hover:text-fg-primary hover:underline focus-visible:ring-1 focus-visible:ring-focus"
          >
            {chat.name}
          </button>
          <span className="min-w-0 wrap-anywhere">{agentProviderName(chat.provider)}</span>
          <span className="min-w-0 wrap-anywhere">{chat.machine}</span>
          <span className="shrink-0">{needs.waited}</span>
        </p>
        <h3 className="text-[length:var(--ds-font-size-20)] leading-(--ds-font-leading-20) font-medium break-words">
          {needs.title}
        </h3>
      </div>
      <p className="selectable text-ui break-words">{needs.why}</p>
      <code className="selectable rounded-ds-sm bg-fill-control p-ds-2 text-xs wrap-anywhere whitespace-pre-wrap">
        {needs.command}
      </code>
      <ReviewActions>
        <Button variant="outline" onClick={open}>
          Open chat
        </Button>
        <Button variant="ghost" onClick={actions.onDecline}>
          {needs.decline}
        </Button>
        <Button onClick={actions.onAllow}>{needs.allow}</Button>
      </ReviewActions>
    </section>
  );
}

/** The bot reached its quiet safety limit. Only now does the host see what it used. */
function Paused({ job, actions }: { job: Job; actions: JobActions }) {
  if (!job.used) return null;
  return (
    <section
      aria-label="Paused"
      className="flex items-center gap-ds-3 rounded-ds-xl bg-surface-raised p-ds-group"
    >
      <div className="min-w-0 flex-1">
        <p className="text-ui font-medium">Paused at its limit</p>
        <p className="text-xs text-fg-secondary">
          {job.used.steps} steps over {job.used.minutes} min
        </p>
      </div>
      <Button size="sm" variant="ghost" onClick={actions.onStop}>
        Stop
      </Button>
      <Button size="sm" onClick={actions.onContinue}>
        Continue
      </Button>
    </section>
  );
}

/**
 * The job, as its channel thread: a pinned summary, the conversation with the bot's updates, and
 * the composer. Replying here is how anyone in the channel steers the bot. The host also sees what
 * needs them above the composer, and can stop the job from the panel's menu.
 */
export function JobThread({
  job,
  role,
  view,
  onClose,
  onOpenChat,
  onOpenOutput,
  actions = {},
}: {
  job: Job;
  role: JobRole;
  view: TeamView;
  onClose: () => void;
  onOpenChat?: (chat: JobChat) => void;
  onOpenOutput?: (output: JobOutput) => void;
  actions?: JobActions;
}) {
  const host = role === "host";
  const log = useRef<HTMLDivElement>(null);
  // A thread opens on its latest message, as a channel's does.
  useLayoutEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [job.thread.length]);
  return (
    <SidePanel
      label={job.title}
      data-job-thread={job.state}
      className="h-full w-full max-w-md shrink-0 bg-surface"
      header={
        <>
          <SidePanelTitle icon={<MessagesSquare />} detail={`#${job.room}`}>
            {job.title}
          </SidePanelTitle>
          <SidePanelClose label="Close thread" onClick={onClose} />
        </>
      }
    >
      <JobSummary job={job} role={role} onOpenChat={onOpenChat} onOpenOutput={onOpenOutput} />
      <div
        ref={log}
        role="log"
        aria-label="Thread"
        tabIndex={0}
        className="min-h-0 flex-1 space-y-ds-1 overflow-y-auto px-ds-3 py-ds-2"
      >
        {job.thread.map((message) => (
          <ThreadMessage key={message.id} message={message} job={job} view={view} />
        ))}
      </div>
      <div className="flex flex-col gap-ds-2 px-ds-gutter pb-ds-group">
        {host && job.state === "needs-you" && (
          <NeedsYou job={job} onOpenChat={onOpenChat} actions={actions} />
        )}
        {host && job.state === "paused" && <Paused job={job} actions={actions} />}
        {job.state === "proposed" && (
          <section
            aria-label="Start the job"
            className="rounded-ds-xl bg-surface-raised px-ds-group pb-ds-group"
          >
            <JobProposal job={job} role={role} onStart={actions.onStart} />
          </section>
        )}
        <ComposerShell sendLabel="Reply" canSend={false}>
          <textarea
            aria-label="Reply"
            placeholder={`Reply to @${job.bot.name}`}
            className="ds-composer-text w-full resize-none bg-transparent outline-none placeholder:text-fg-secondary"
          />
        </ComposerShell>
      </div>
    </SidePanel>
  );
}

/** A prompt the bot sent, labelled with the bot as the timeline labels Supervisor's. */
function DriverPrompt({ text, bot }: { text: string; bot: string }) {
  return (
    <article
      data-driver-prompt=""
      className="ml-auto max-w-[90%] rounded-2xl bg-raised-fill px-4 py-3"
    >
      <p className="mb-1 flex items-center gap-x-ds-1 text-xs text-fg-secondary">
        <BotAvatar name={bot} size={14} />
        From @{bot}
      </p>
      <p className="whitespace-pre-wrap">{text}</p>
    </article>
  );
}

/**
 * One chat in a job, read live from the host's machine. The host can type into it, which takes it
 * over from the bot. A viewer reads it and can fork it to their own machine, or save it for later:
 * a saved chat stays under its channel in their sidebar after the job ends. It is a link, not a
 * copy, so it opens only while the host's machine is on; Fork is how to keep a copy.
 */
export function JobChatPanel({
  job,
  chat,
  items,
  role,
  saved: savedAtFirst = false,
  onClose,
  onFork,
  onSaveChange,
}: {
  job: Job;
  chat: JobChat;
  items: typeof drivenChat;
  role: JobRole;
  saved?: boolean;
  onClose: () => void;
  onFork?: ((choice: ForkChoice) => void) | undefined;
  onSaveChange?: ((saved: boolean) => void) | undefined;
}) {
  const drivers = new Map(items.flatMap((item) => (item.driver ? [[item.id, item.driver]] : [])));
  const host = role === "host";
  const live =
    chat.status === "working" || chat.status === "starting" || chat.status === "needs_input";
  const [saved, setSaved] = useState(savedAtFirst);
  return (
    <SidePanel
      label={chat.name}
      data-job-chat-panel={role}
      className="h-full w-full max-w-md shrink-0 bg-surface"
      header={
        <>
          <ChatIcon chat={chat} />
          <h2 className="min-w-0 flex-1 truncate text-ui" title={chat.name}>
            {chat.name}
          </h2>
          <span
            role="img"
            aria-label={`On ${chat.machine}`}
            title={chat.machine}
            className="flex shrink-0"
          >
            <PersonAvatar id={job.host.id} name={job.host.name} />
          </span>
          {!host && (
            // Saved for this person, as a message is (team/message-actions.tsx): pinning stays
            // the channel's, on the job's request.
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={saved ? "Remove from saved" : "Save for later"}
              aria-pressed={saved}
              title={saved ? "Remove from saved" : "Save for later"}
              onClick={() => {
                setSaved(!saved);
                onSaveChange?.(!saved);
              }}
            >
              {saved ? <BookmarkCheck /> : <Bookmark />}
            </Button>
          )}
          <SidePanelClose label="Close chat" onClick={onClose} />
        </>
      }
    >
      <div
        aria-label="Chat history"
        tabIndex={0}
        className="chat-scroll selectable min-h-0 flex-1 space-y-ds-4 overflow-y-auto px-ds-gutter py-ds-group"
      >
        {timelineView(items).map((entry) => {
          const driver = drivers.get(entry.id);
          return driver ? (
            <DriverPrompt key={entry.id} text={entry.text} bot={driver} />
          ) : (
            <TimelineItem
              key={entry.id}
              item={entry}
              live={entry.status === "running"}
              animate={false}
            />
          );
        })}
      </div>
      <div className="px-ds-gutter pb-ds-group">
        {host ? (
          <ComposerShell sendLabel="Send and take over" canSend={false}>
            <textarea
              aria-label="Message"
              placeholder={`Take over from @${job.bot.name}`}
              className="ds-composer-text w-full resize-none bg-transparent outline-none placeholder:text-fg-secondary"
            />
          </ComposerShell>
        ) : (
          <div className="flex items-center gap-ds-3">
            <p className="flex min-w-0 flex-1 items-center gap-ds-2 text-xs text-fg-secondary">
              <PersonAvatar id={job.host.id} name={job.host.name} size={16} />
              <span className="truncate">
                {live ? "Watching " : ""}
                {firstName(job.host)}’s chat on {chat.machine}
              </span>
            </p>
            {/* While the bot is still working, forking duplicates its work on the viewer's
                account, and replying in the thread is how to change its direction: Fork stays
                secondary. Once the chat has ended, forking is the only way to carry it on. */}
            <ForkButton chat={chat} host={job.host} primary={!live} onFork={onFork} />
          </div>
        )}
      </div>
    </SidePanel>
  );
}

/**
 * The sidebar with jobs. Each thing shows once, where it lives: a job under the channel whose
 * thread it is, beside the live chats people started there and the ones this person saved; the chats on this person's
 * machines under their project, with the bot's avatar on the ones it drives. A bot's row only says
 * it is working, and opens the direct conversation with it, as it does today.
 */
export function JobsSidebar({
  jobs,
  channelChats,
  selected,
  forks = [],
  onSelect,
}: {
  jobs: { job: Job; role: JobRole }[];
  channelChats: {
    room: string;
    chats: { chat: JobChat; host: Job["host"]; saved?: boolean }[];
  }[];
  selected?: string;
  /**
   * This person's own chats outside jobs, under their project: forks (with whose chat they came
   * from) and chats they started, marked when shared to a channel.
   */
  forks?: { chat: JobChat; project: string; from?: Job["host"]; shared?: string }[];
  onSelect?: (target: { kind: "job" | "chat" | "own" | "room" | "bot"; id: string }) => void;
}) {
  const live = jobs.filter(({ job }) => jobIsLive(job));
  const projects = [...new Set(["website", ...forks.map((own) => own.project)])];
  const bots = [...new Map(jobs.map(({ job }) => [job.bot.id, job.bot])).values()];
  const rooms = [
    ...new Set([...live.map(({ job }) => job.room), ...channelChats.map((c) => c.room)]),
  ];
  const projectChats = [
    ...new Map(
      jobs
        .filter(({ role }) => role === "host")
        .flatMap(({ job }) => job.chats.map((chat) => [chat.id, { chat, bot: job.bot }] as const)),
    ).values(),
  ];
  return (
    <nav
      aria-label="Sidebar"
      className="flex w-(--sidebar-width) shrink-0 flex-col gap-ds-group bg-sidebar p-ds-2"
    >
      <SidebarSection title="Bots">
        {bots.map((bot) => (
          // Working, and nothing more: what needs the person is marked once, on the job.
          <SidebarItem
            key={bot.id}
            icon={
              <BotAvatar name={bot.name} working={live.some(({ job }) => job.bot.id === bot.id)} />
            }
            label={bot.name}
            onClick={() => onSelect?.({ kind: "bot", id: bot.id })}
          />
        ))}
      </SidebarSection>
      <SidebarSection title="Channels">
        {rooms.map((room) => (
          <div key={room}>
            <SidebarItem
              icon={<Hash className="size-ds-icon-sm" />}
              label={room}
              selected={selected === room}
              onClick={() => onSelect?.({ kind: "room", id: room })}
            />
            <div className="pl-ds-4">
              {live
                .filter(({ job }) => job.room === room)
                .map(({ job, role }) => (
                  <SidebarItem
                    key={job.id}
                    data-sidebar-job={job.state}
                    selected={selected === job.id}
                    icon={
                      <span className="flex size-5 items-center justify-center">
                        <StatusMark
                          status={jobMark(job, role)}
                          label={jobStateLabel(job, role).text}
                        />
                      </span>
                    }
                    label={job.title}
                    onClick={() => onSelect?.({ kind: "job", id: job.id })}
                    trailing={
                      role === "host" && job.state === "needs-you" ? (
                        <CountMark count={1} tone="needs-you" label="needs you" />
                      ) : role === "viewer" ? (
                        <PersonAvatar id={job.host.id} name={job.host.name} size={16} />
                      ) : undefined
                    }
                  />
                ))}
              {channelChats
                .filter((c) => c.room === room)
                .flatMap((c) => c.chats)
                .map(({ chat, host, saved }) => (
                  <SidebarItem
                    key={chat.id}
                    data-sidebar-chat={saved ? "saved" : "live"}
                    selected={selected === chat.id}
                    icon={<ChatIcon chat={chat} />}
                    label={chat.name}
                    onClick={() => onSelect?.({ kind: "chat", id: chat.id })}
                    trailing={
                      <span className="flex items-center gap-ds-1">
                        {saved && (
                          <BookmarkCheck
                            aria-label="Saved"
                            className="size-ds-icon-xs shrink-0 text-fg-secondary"
                          />
                        )}
                        <PersonAvatar id={host.id} name={host.name} size={16} />
                      </span>
                    }
                  />
                ))}
            </div>
          </div>
        ))}
      </SidebarSection>
      <SidebarSection title="Projects">
        {projects.map((project) => (
          <div key={project}>
            <SidebarItem
              icon={<span className="size-5 rounded-ds-sm bg-fill-active" aria-hidden="true" />}
              label={project}
            />
            <div className="pl-ds-4">
              {project === "website" &&
                projectChats.map(({ chat, bot }) => (
                  <SidebarItem
                    key={chat.id}
                    selected={selected === chat.id}
                    icon={<ChatIcon chat={chat} />}
                    label={chat.name}
                    onClick={() => onSelect?.({ kind: "chat", id: chat.id })}
                    trailing={<BotAvatar name={bot.name} size={16} />}
                  />
                ))}
              {forks
                .filter((fork) => fork.project === project)
                .map(({ chat, from, shared }) => (
                  <SidebarItem
                    key={chat.id}
                    data-sidebar-own={shared ? "shared" : from ? "fork" : "private"}
                    selected={selected === chat.id}
                    icon={<ChatIcon chat={chat} />}
                    label={chat.name}
                    onClick={() => onSelect?.({ kind: "own", id: chat.id })}
                    trailing={
                      shared ? (
                        <Users
                          aria-label={`Shared in #${shared}`}
                          className="size-ds-icon-xs shrink-0 text-fg-secondary"
                        />
                      ) : (
                        from && <PersonAvatar id={from.id} name={from.name} size={16} />
                      )
                    }
                  />
                ))}
            </div>
          </div>
        ))}
      </SidebarSection>
    </nav>
  );
}
