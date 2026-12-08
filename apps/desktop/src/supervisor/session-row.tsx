import { useContext, useState, type ReactNode } from "react";
import type { AgentInfo, WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { RowWorking, SidebarDot } from "@/workspace/sidebar-tabs";
import { shortAge } from "@/lib/format-date";
import { NoticeChat, RowWorkspace } from "@/agents/timeline-item";
import { AskButton } from "./ask-button";
import { BotCharacterMark } from "./bot-character-mark";
import { QuickApproval } from "./quick-approval";
import {
  SESSION_WORD,
  useSessionWords,
  waitsOnPerson,
  type SessionKind,
  type SessionOutcome,
} from "./session-state";
import { supervisorAgentName } from "./reference-context";
import { botName } from "./pane";
import { TryAgain } from "./try-again";

/** The state as a word with its mark: the spinner while working, a dot for what needs the person. */
export function SessionState({ kind }: { kind: SessionKind }) {
  return (
    <span data-session-state={kind} className="flex h-5 shrink-0 items-center gap-1.5 text-xs">
      {kind === "working" ? (
        <RowWorking />
      ) : waitsOnPerson(kind) ? (
        <SidebarDot dot="attention" />
      ) : kind === "failed" ? (
        <SidebarDot dot="attention" failed />
      ) : null}
      <span
        data-session-word=""
        className={cn(
          "font-medium",
          kind === "failed"
            ? "text-destructive"
            : waitsOnPerson(kind)
              ? "text-foreground"
              : "text-muted-foreground",
        )}
      >
        {SESSION_WORD[kind]}
      </span>
    </span>
  );
}

/** Stops a working session's turn, as the chat's own stop does (it asks for no confirmation). */
function StopSession({ agent }: { agent: AgentInfo }) {
  const connection = useContext(TerminalConnectionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!connection) return null;
  const stop = async () => {
    if (!agent.turnId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await connection.requestAgent(
        { kind: "interrupt", sessionId: agent.id, turnId: agent.turnId },
        crypto.randomUUID(),
      );
      if (result.outcome.status === "error") throw new Error(result.outcome.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not stop");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="pointer-events-auto flex flex-wrap items-center gap-1.5">
      <Button
        size="xs"
        variant="outline"
        disabled={busy || !agent.turnId || connection.state.status !== "ready"}
        onClick={() => void stop()}
      >
        Stop
      </Button>
      {error && <span className="text-xs text-destructive">{error}</span>}
    </span>
  );
}

export interface SessionAsk {
  label: string;
  onAsk: () => void;
  canAsk: boolean;
}

/**
 * The session's actions, the same in every place: Stop while it works, Allow once and Decline for
 * an approval, Answer for a question (the review, or its chat where there is none), Try again for a
 * failure, then Open chat in every state. Asking stands apart at the right edge, for what needs the
 * person.
 */
export function SessionActions({
  agent,
  kind,
  onOpen,
  onAnswer,
  ask,
  className,
}: {
  agent: AgentInfo;
  kind: SessionKind;
  onOpen: () => void;
  onAnswer?: (() => void) | undefined;
  ask?: SessionAsk | null | undefined;
  className?: string;
}) {
  const pending = agent.pending[0];
  const control = "pointer-events-auto";
  return (
    <div
      data-session-actions=""
      className={cn("flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2", className)}
    >
      <span className="flex flex-wrap items-center gap-1.5">
        {kind === "working" && <StopSession agent={agent} />}
        {kind === "approval" && pending && (
          <QuickApproval agent={agent} pending={pending} className={control} />
        )}
        {(kind === "question" || kind === "request") && (
          <Button size="xs" className={control} onClick={onAnswer ?? onOpen}>
            Answer
          </Button>
        )}
        {kind === "failed" && (
          <TryAgain key={agent.turnId ?? agent.id} agent={agent} className={control} />
        )}
        <Button size="xs" variant="outline" className={control} onClick={onOpen}>
          {kind === "paused" ? "Review queue" : "Open chat"}
        </Button>
      </span>
      {ask && (waitsOnPerson(kind) || kind === "failed") && (
        <AskButton label={ask.label} disabled={!ask.canAsk} onClick={ask.onAsk} />
      )}
    </div>
  );
}

/**
 * The compact row: the chat's line ("Workspace / Chat", with the owning bot first outside its own
 * page), then its state, what it says and its actions on a second line, which the actions leave
 * only when the row is too narrow for them. The whole row is one target, opening the review for
 * what needs the person and the chat otherwise; its own controls sit above it.
 */
export function SessionRow({
  agent,
  update,
  task,
  updatedAt,
  workspace,
  owner = null,
  looks,
  now,
  onOpen,
  onReview,
  onAnswer,
  ask,
  selected = false,
  short,
  as: Tag = "li",
  className,
  rowData,
  openData,
  outcome = null,
}: {
  agent: AgentInfo;
  update: string;
  task: string;
  updatedAt: string;
  /** The workspace's name; "" for a bot's own conversation. */
  workspace: string;
  /** The owning bot's container ID, shown before the chat outside that bot's own page. */
  owner?: string | null;
  looks: WorkspaceSnapshot | null;
  now: number;
  onOpen: () => void;
  onReview?: (() => void) | undefined;
  onAnswer?: (() => void) | undefined;
  ask?: SessionAsk | null | undefined;
  selected?: boolean;
  short?: (path: string) => string;
  as?: "li" | "div";
  className?: string;
  /** Data attributes for the row and its open target, where a place keeps its own. */
  rowData?: Record<`data-${string}`, string | undefined>;
  openData?: Record<`data-${string}`, string | undefined>;
  /** An earlier piece of work: how it ended, with only Open chat. */
  outcome?: SessionOutcome | null;
}) {
  const words = useSessionWords(agent, update, task, short, outcome);
  const name = agent.supervisor ? botName(looks, agent.projectId) : supervisorAgentName(agent);
  const review =
    !outcome && (waitsOnPerson(words.kind) || words.kind === "failed") ? onReview : undefined;
  return (
    <Tag
      {...rowData}
      data-session-row={words.kind}
      data-session-id={agent.id}
      className={cn(
        "relative rounded-md hover:bg-accent/60 has-[:focus-visible]:bg-accent/60",
        selected && "bg-accent",
        className,
      )}
    >
      <button
        type="button"
        onClick={review ?? onOpen}
        aria-label={`${review ? "Review" : "Open"} ${name}`}
        aria-haspopup={review ? "dialog" : undefined}
        aria-expanded={review ? selected : undefined}
        data-session-open=""
        {...openData}
        className="absolute inset-0 rounded-md outline-none"
      />
      <div className="pointer-events-none relative flex min-w-0 items-start gap-2 px-2 py-1.5 text-ui">
        <span className="flex h-5 shrink-0 items-center">
          {owner || agent.supervisor ? (
            <BotCharacterMark workspace={looks} botId={owner ?? agent.projectId} size={16} />
          ) : (
            <RowWorkspace sessionId={agent.id} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex h-5 min-w-0 items-center gap-2">
            {owner && (
              <span
                data-session-owner=""
                className="max-w-[40%] shrink-0 truncate text-muted-foreground [text-box:trim-both_cap_alphabetic]"
              >
                {botName(looks, owner)}
              </span>
            )}
            <NoticeChat
              title
              chat={{ workspace: agent.supervisor ? "" : workspace, label: name }}
              sessionId={agent.id}
              onOpen={onOpen}
              className="flex-1"
            />
            {words.kind !== "working" && (
              <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums [text-box:trim-both_cap_alphabetic]">
                {shortAge(updatedAt, now)}
              </span>
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 pt-0.5">
            <SessionState kind={words.kind} />
            {words.meta}
            {words.line ? (
              <span
                data-session-line=""
                title={words.lineText || undefined}
                className={cn(
                  "min-w-0 flex-1 basis-32 truncate leading-5",
                  words.kind === "working" || words.kind === "done" || words.kind === "stopped"
                    ? "text-muted-foreground"
                    : "text-foreground",
                )}
              >
                {words.line}
              </span>
            ) : (
              <span className="flex-1" />
            )}
            {outcome ? (
              <span data-session-actions="" className="ml-auto flex">
                <Button
                  size="xs"
                  variant="outline"
                  className="pointer-events-auto"
                  onClick={onOpen}
                >
                  Open chat
                </Button>
              </span>
            ) : (
              <SessionActions
                agent={agent}
                kind={words.kind}
                onOpen={onOpen}
                onAnswer={onAnswer}
                ask={ask}
                className="ml-auto"
              />
            )}
          </div>
        </div>
      </div>
    </Tag>
  );
}

/**
 * The Kanban's card: whose it is, the chat's name, its workspace, its state with what it says, two
 * lines at most, then the same actions as the row. The whole card is one target, as before.
 */
export function SessionCard({
  agent,
  update,
  task,
  who,
  workspace,
  title,
  onCard,
  cardLabel,
  onOpen,
  onAnswer,
  ask,
  short,
  kind = "chat",
}: {
  agent: AgentInfo;
  update: string;
  task: string;
  /** A chat's card, or one waiting for a hand-off's request. */
  kind?: "chat" | "handoff";
  who: ReactNode;
  workspace: string;
  title: string;
  /** What the card itself does: the review for what needs the person, else its owner's page. */
  onCard: () => void;
  cardLabel: string;
  onOpen: () => void;
  onAnswer?: (() => void) | undefined;
  ask?: SessionAsk | null | undefined;
  short?: (path: string) => string;
}) {
  const words = useSessionWords(agent, update, task, short);
  return (
    <li
      data-board-card={kind}
      data-session-card={words.kind}
      data-session-id={agent.id}
      className="relative rounded-lg border bg-background text-ui hover:bg-accent/40 has-[:focus-visible]:bg-accent/40"
    >
      <button
        type="button"
        aria-label={cardLabel}
        onClick={onCard}
        className="absolute inset-0 rounded-lg outline-none"
      />
      <div className="pointer-events-none relative flex min-w-0 flex-col gap-1 p-3">
        {who && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {who}
          </span>
        )}
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate font-medium">{title}</span>
          {/* Kept for the board's own checks: a failure reads as one wherever it sits. */}
          {words.kind === "failed" && <span data-board-failed="" className="sr-only" />}
        </span>
        {workspace && <span className="truncate text-xs text-muted-foreground">{workspace}</span>}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <SessionState kind={words.kind} />
          {words.meta}
        </span>
        {words.line && (
          <span
            data-session-line=""
            title={words.lineText || undefined}
            className={cn(
              "line-clamp-2 text-xs break-words",
              words.kind === "working" || words.kind === "done" || words.kind === "stopped"
                ? "text-muted-foreground"
                : "text-foreground",
            )}
          >
            {words.line}
          </span>
        )}
        <SessionActions
          agent={agent}
          kind={words.kind}
          onOpen={onOpen}
          onAnswer={onAnswer}
          ask={ask}
          className="mt-1.5"
        />
      </div>
    </li>
  );
}
