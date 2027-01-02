import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  CircleOff,
  Folder,
  Info,
  LoaderCircle,
  Lock,
  MessageSquare,
  ShieldAlert,
} from "lucide-react";
import {
  agentProviderName,
  quickChoices,
  type AgentAnswered,
  type AgentInfo,
  type AgentPending,
} from "@concors/protocol";
import type { BotJob } from "@concors/api-client";
import { approvalParts } from "@/agents/approval-summary";
import { approvalDetails } from "@/agents/approval-details";
import { ApprovalReview, CommandPreview, PendingInput } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import type { Fleet, Source } from "@/machines/fleet-context";
import { pickOf, useExplanation } from "@/personal/explanation";
import { useResponse } from "@/personal/use-response";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useHomePath } from "@/workspace/home-path";
import {
  latestAnswer,
  notSent,
  requestCommand,
  requestKind,
  requestTitle,
  settledLine,
  waitingLine,
} from "./job-request-state";
import { shortTime } from "./state";

/**
 * The request of a chat a bot started, inside the bot's task card: what the chat asks and the
 * answers Tasks offers for it, so the person settles it where they were told about it. It is the
 * chat's own request, answered by its ID through the machine that runs the chat, so one answer
 * settles it here, in Tasks and in the chat, and a second is refused. A message typed under the
 * card is never an answer. What the card cannot answer opens the chat.
 */

const box = "grid min-w-0 gap-ds-2 rounded-ds-lg bg-surface-raised p-ds-3";
const quiet = "flex min-w-0 items-center gap-ds-1 text-xs text-fg-secondary";
const iconSize = "size-ds-icon-sm shrink-0";

/** Which chat asks: its name, then who runs it and in which project. */
function From({
  chat,
  project,
  open,
}: {
  chat: AgentInfo;
  project?: string | undefined;
  open?: ReactNode;
}) {
  const asker = chat.providerLabel ?? agentProviderName(chat.provider);
  return (
    <div className={quiet} data-job-request-from="">
      <MessageSquare className={iconSize} aria-hidden />
      <span className="truncate font-medium text-fg-primary">{chat.name || "Chat"}</span>
      <span className="truncate">{project ? `${asker} in ${project}` : asker}</span>
      {open && <span className="ml-auto shrink-0">{open}</span>}
    </div>
  );
}

/** Open chat as the arrow at the card's top right, where the card is too narrow for its label. */
function OpenArrow({ onOpen }: { onOpen: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Open chat"
      className="@md:hidden"
      onClick={onOpen}
    >
      <ArrowUpRight />
    </Button>
  );
}

function OpenChat({ onOpen, primary = false }: { onOpen: () => void; primary?: boolean }) {
  return (
    <Button
      variant={primary ? "default" : "ghost"}
      size="sm"
      className={primary ? "" : "hidden @md:inline-flex"}
      onClick={onOpen}
    >
      <ArrowUpRight />
      Open chat
    </Button>
  );
}

/** The answers: in a row at the card's right, or two full-width buttons where it is narrow. */
const foot =
  "flex min-w-0 flex-wrap items-center gap-ds-2 pointer-coarse:[&_button]:min-h-(--ds-size-touch)";
const answers =
  "flex min-w-0 flex-1 flex-wrap justify-end gap-ds-2 [&>button]:flex-1 @md:[&>button]:flex-none";

function Line({ icon, children, tone }: { icon: ReactNode; children: ReactNode; tone?: "danger" }) {
  return (
    <p
      role={tone ? "alert" : "status"}
      className={`flex min-w-0 items-start gap-ds-1 text-xs wrap-anywhere ${tone ? "text-status-danger" : "text-fg-secondary"} [&>svg]:mt-px [&>svg]:size-ds-icon-sm [&>svg]:shrink-0`}
    >
      {icon}
      <span>{children}</span>
    </p>
  );
}

interface Waiting {
  chat: AgentInfo;
  pending: AgentPending;
}

function OpenRequest({
  chat,
  pending,
  project,
  canEdit,
  nudged,
  onOpen,
  onSent,
  onFailed,
}: Waiting & {
  project?: string | undefined;
  canEdit: boolean;
  nudged: boolean;
  onOpen: () => void;
  onSent: () => void;
  onFailed: () => void;
}) {
  const home = useHomePath();
  const { disabled, busy, offline, failure, respond } = useResponse({
    sessionId: chat.id,
    pending,
    canEdit,
    surface: "bot",
  });
  // A machine that is back but has not sent its projects yet is still away, not one the person may
  // only read: who may only read a task is shown ReadOnlyRequest, and never this card.
  const away = offline || !canEdit;
  const kind = requestKind(pending);
  const asker = chat.providerLabel ?? agentProviderName(chat.provider);
  const explanation = useExplanation(chat, "request");
  const pick = kind === "question" ? pickOf(explanation) : undefined;
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const send = async (value: Parameters<typeof respond>[0]) => {
    if (await respond(value)) onSent();
    else onFailed();
  };
  const command = requestCommand(pending);
  const choices = kind === "approval" ? quickChoices(pending) : null;
  const details = !command && kind === "approval" ? approvalDetails(pending)?.view : undefined;
  const lead = !command && kind === "approval" ? approvalParts(pending).lead : "";
  const folder = command?.folder ?? (command ? chat.directory : undefined);
  return (
    <section
      aria-label={requestTitle(pending, asker)}
      data-job-request={pending.id}
      data-job-request-kind={kind}
      className={box}
    >
      <From chat={chat} project={project} open={<OpenArrow onOpen={onOpen} />} />
      <h4 className="flex min-w-0 items-start gap-ds-2 text-ui font-medium wrap-anywhere">
        {pending.kind === "approval" && (
          <span className="mt-px flex size-ds-5 shrink-0 items-center justify-center rounded-full bg-attention text-on-attention">
            <ShieldAlert className="size-ds-icon-xs" aria-hidden />
          </span>
        )}
        {requestTitle(pending, asker)}
      </h4>
      {command?.command && (
        <CommandPreview key={pending.id} command={command.command.trim()} lead="" />
      )}
      {folder && (
        <p className={quiet} title={folder}>
          <Folder className={iconSize} aria-hidden />
          <span className="sr-only">Runs in </span>
          <span className="wrap-anywhere">{home(folder)}</span>
        </p>
      )}
      {lead && (
        <p className="text-xs wrap-anywhere whitespace-pre-wrap text-fg-secondary">{lead}</p>
      )}
      {details && <ApprovalReview view={details} />}
      {kind === "question" && (
        <PendingInput
          pending={pending}
          embeddedQuestion
          plain
          embeddedActions={slot}
          recommended={pick}
          disabled={disabled}
          onRespond={send}
        />
      )}
      {away ? (
        <Line icon={<CircleOff aria-hidden />}>Offline. Reconnect to answer.</Line>
      ) : failure ? (
        <Line tone="danger" icon={<CircleAlert aria-hidden />}>
          {notSent(failure, offline)}
        </Line>
      ) : (
        nudged &&
        kind !== "chat" && (
          <Line icon={<Info aria-hidden />}>Still waiting. Choose an answer below.</Line>
        )
      )}
      {kind === "chat" ? (
        <div className={`${foot} justify-end`}>
          <OpenChat primary onOpen={onOpen} />
        </div>
      ) : (
        <div className={foot}>
          <OpenChat onOpen={onOpen} />
          {kind === "question" ? (
            <div ref={setSlot} className={answers} />
          ) : (
            choices && (
              <div className={answers}>
                <Button
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => void send(choices.decline)}
                >
                  {choices.decline.label}
                </Button>
                <Button
                  disabled={disabled}
                  aria-busy={busy || undefined}
                  onClick={() => void send(choices.allow)}
                >
                  {busy && (
                    <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />
                  )}
                  {busy ? "Sending" : choices.allow.label}
                </Button>
              </div>
            )
          )}
        </div>
      )}
    </section>
  );
}

/** A request that waits behind the open one: one line named by its chat, and Review to open it. */
function WaitingRequest({ chat, pending, onReview }: Waiting & { onReview: () => void }) {
  const command = requestCommand(pending)?.command?.trim();
  return (
    <div className={`${box} py-ds-2`} data-job-request-waiting={pending.id}>
      <div className={quiet}>
        <MessageSquare className={iconSize} aria-hidden />
        <span className="shrink-0 font-medium text-fg-primary">{chat.name || "Chat"}</span>
        <span className="shrink-0">{waitingLine(pending)}</span>
        {command && <code className="truncate font-mono">{command}</code>}
        <Button variant="secondary" size="sm" className="ml-auto" onClick={onReview}>
          Review
        </Button>
      </div>
    </div>
  );
}

/** A settled request, folded to one line: what was answered, for what, where and when. */
function Settled({
  answer,
  here,
  late,
  command,
}: {
  answer: AgentAnswered;
  here: boolean;
  late: boolean;
  command?: string | undefined;
}) {
  const { text, place } = settledLine(answer, here, late);
  return (
    <div className={`${box} py-ds-2`} data-job-request-settled={answer.id}>
      <p role="status" className={quiet}>
        <Check className={iconSize} aria-hidden />
        <span className="shrink-0 font-medium text-fg-primary">{text}</span>
        {command && <code className="truncate font-mono">{command}</code>}
        <span className="ml-auto shrink-0">
          {place} {shortTime(answer.at)}
        </span>
      </p>
      {late && !here && <p className="text-xs text-fg-secondary">Your answer was not sent.</p>}
    </div>
  );
}

/**
 * Requests answered from a card in this window. A card is drawn again whenever its chat is opened
 * somewhere else, and it still says "You allowed once" for the answer it sent.
 */
const answeredHere = new Set<string>();

/** What this card has seen of a request, which the chat forgets once it is answered. */
interface Seen {
  chat: string;
  command?: string | undefined;
  at: string;
  here?: boolean;
  late?: boolean;
}

/**
 * The requests of a task's chats, for the person who can control them: the first open with its
 * answers, any other as a line. Once answered, here or anywhere, they fold to what was answered.
 */
export function JobRequests({
  job,
  machine,
  chats,
  fleet,
  repliedAt,
}: {
  /** A job with steps, or a plain chat the bot started: both can stop, and both have a start. */
  job: Pick<BotJob, "status" | "createdAt">;
  machine: Source;
  chats: AgentInfo[];
  fleet: Fleet | null;
  /** When the person last wrote in the bot's chat: a message since the request is not an answer. */
  repliedAt?: string | undefined;
}) {
  // A stopped task asks nothing more: what its chat asks after that is for work started since.
  const waiting: Waiting[] =
    job.status === "stopped"
      ? []
      : chats.flatMap((chat) => (chat.pending[0] ? [{ chat, pending: chat.pending[0] }] : []));
  const arriving =
    job.status === "stopped"
      ? []
      : chats.filter((chat) => chat.status === "needs_input" && !chat.pending.length);
  const [seen, setSeen] = useState<Record<string, Seen>>({});
  const [chosen, choose] = useState<string>();
  // Noted as they arrive, while rendering: the chat forgets a request once it is answered.
  const added = waiting.filter((w) => !seen[w.pending.id]);
  if (added.length)
    setSeen({
      ...seen,
      ...Object.fromEntries(
        added.map(({ chat, pending }) => [
          pending.id,
          {
            chat: chat.name || "Chat",
            command: requestCommand(pending)?.command?.trim(),
            at: chat.attention?.kind === "needs_input" ? chat.attention.createdAt : chat.updatedAt,
          },
        ]),
      ),
    });
  const mark = (id: string, change: Partial<Seen>) =>
    setSeen((current) =>
      current[id] ? { ...current, [id]: { ...current[id], ...change } } : current,
    );
  const open = waiting.find((w) => w.pending.id === chosen) ?? waiting[0];
  const visit = (chat: AgentInfo) => fleet?.visit(machine.host, { kind: "agent", id: chat.id });
  const projects = machine.connection.workspace?.projects;
  const project = (chat: AgentInfo) => projects?.find((p) => p.id === chat.projectId)?.name;
  const settled = waiting.length ? undefined : latestAnswer(chats, job.createdAt);
  // A request this card showed that went with no answer: its chat was stopped.
  const dropped =
    job.status === "stopped" && !waiting.length
      ? Object.entries(seen).find(
          ([id]) => !chats.some((chat) => chat.answered?.some((a) => a.id === id)),
        )?.[1]
      : undefined;
  const droppedChat = dropped && chats.find((chat) => (chat.name || "Chat") === dropped.chat);
  return (
    <TerminalConnectionContext value={machine.connection.transport}>
      {open && (
        <OpenRequest
          key={open.pending.id}
          {...open}
          project={project(open.chat)}
          canEdit={machine.canEdit}
          nudged={!!repliedAt && repliedAt > (seen[open.pending.id]?.at ?? repliedAt)}
          onOpen={() => visit(open.chat)}
          onSent={() => {
            answeredHere.add(open.pending.id);
            mark(open.pending.id, { here: true });
          }}
          onFailed={() => mark(open.pending.id, { late: true })}
        />
      )}
      {waiting
        .filter((w) => w !== open)
        .map((w) => (
          <WaitingRequest key={w.pending.id} {...w} onReview={() => choose(w.pending.id)} />
        ))}
      {!waiting.length &&
        arriving.map((chat) => (
          <div key={chat.id} className={box} data-job-request-loading="" aria-busy="true">
            <From
              chat={chat}
              project={project(chat)}
              open={<OpenArrow onOpen={() => visit(chat)} />}
            />
            <span className="sr-only" role="status">
              Loading the request
            </span>
            <span
              aria-hidden
              className="block h-3.5 w-2/3 rounded-ds-sm bg-fill-control motion-safe:animate-pulse"
            />
            <span
              aria-hidden
              className="block h-8 w-full rounded-ds-sm bg-fill-control motion-safe:animate-pulse"
            />
            <div className={foot}>
              <OpenChat onOpen={() => visit(chat)} />
            </div>
          </div>
        ))}
      {dropped ? (
        <div className={`${box} py-ds-2`} data-job-request-stopped="">
          <p role="status" className={quiet}>
            <CircleOff className={iconSize} aria-hidden />
            <span className="wrap-anywhere">
              {dropped.chat} was stopped before this was answered
            </span>
            {droppedChat && (
              <span className="ml-auto shrink-0">
                <Button variant="ghost" size="sm" onClick={() => visit(droppedChat)}>
                  <ArrowUpRight />
                  Open chat
                </Button>
              </span>
            )}
          </p>
        </div>
      ) : (
        settled && (
          <Settled
            answer={settled.answer}
            here={
              settled.answer.surface === "bot" &&
              (!!seen[settled.answer.id]?.here || answeredHere.has(settled.answer.id))
            }
            late={!!seen[settled.answer.id]?.late}
            command={seen[settled.answer.id]?.command}
          />
        )
      )}
    </TerminalConnectionContext>
  );
}

/** For someone who reads the task but cannot control its chat: who it waits on, and no answers. */
export function ReadOnlyRequest({ host }: { host: string }) {
  return (
    <div className={box} data-job-request-readonly="">
      <Line icon={<Lock aria-hidden />}>Only {host} can answer</Line>
    </div>
  );
}
