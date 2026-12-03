import { FileDiff, GitPullRequest, MessageCircle } from "lucide-react";
import { agentProviderName, changedFilesLabel, modelName, type AgentInfo } from "@concors/protocol";
import { cn } from "cn";
import { NoticeChat, RowWorkspace } from "@/agents/timeline-item";
import { ProviderIcon } from "@/agents/provider-icon";
import { shortPath } from "@/agents/short-path";
import { BotAvatar } from "@/bots/bot-character";
import { useBotOf } from "@/bots/use-bots";
import { MemberAvatar } from "@/direct-messages/avatars";
import { Button } from "@/components/ui/button";
import { shortAge } from "@/lib/format-date";
import { personName, useTeamAccess } from "@/team/access";
import { useHomePath } from "@/workspace/home-path";
import { chatState } from "@/workspace/sidebar-rows";
import { RowWorking, SidebarDot } from "@/workspace/sidebar-tabs";
import { briefLine } from "./brief";
import { useExplanation } from "./explanation";
import {
  changedFiles,
  chatOwner,
  needsKind,
  needsSentence,
  reviewKey,
  unseenDone,
  type OverviewRow,
  type PlacedRow,
} from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";

/** What a card can do beyond opening its chat, given by the page that lists it. */
export interface OverviewCardActions {
  /** Opens the chat. */
  onOpen: (agent: AgentInfo) => void;
  /** Opens the chat with Review changes beside it. */
  onReviewChanges: (agent: AgentInfo) => void;
  /** Opens Pull requests, where a chat's sent changes are. */
  onPullRequests: () => void;
  /** Opens or closes a Needs you card's review card; absent on a phone, which opens the chat. */
  onReview?: ((row: OverviewRow, trigger: HTMLButtonElement) => void) | undefined;
  /** Mentions the chat in Supervisor's message; absent for a teammate, who has no Supervisor. */
  onAsk?: ((agent: AgentInfo) => void) | undefined;
  canAsk: boolean;
  /** Whether this person may answer the chat's requests (Steer on it, or the owner). */
  canAnswer: (agent: AgentInfo) => boolean;
}

/**
 * One session on Overview's own page, as a card of its own: "Workspace / Chat", the chat's name a
 * link to it; under Needs you, one plain sentence on what it needs from you (see `needsSentence`)
 * and the command itself for an approval; else its latest update. Then the state line, each part a
 * way in (files changed opens Review changes, a sent pull request opens Pull requests, then its
 * age), the answers it can take right here with Ask Supervisor at the right, and last its model and
 * whose chat it is. The whole card opens its review card under Needs you, else its chat.
 * `compact` is the board's card: the same lines cut to one each, without the latest update, and
 * no answers.
 */
export function OverviewCard({
  row,
  workspace,
  now,
  selected,
  compact = false,
  actions,
  owner,
}: {
  row: OverviewRow & Partial<Pick<PlacedRow, "place" | "waiting">>;
  workspace: string;
  now: number;
  selected: boolean;
  compact?: boolean;
  actions: OverviewCardActions;
  /** Whose chat it is when the machine names nobody: set when Overview lists several machines. */
  owner?: string | undefined;
}) {
  const { agent } = row;
  const name = supervisorAgentName(agent);
  const needs = row.group === "Needs you";
  const kind = needsKind(row);
  const state = chatState(agent);
  // An offline machine's card is its last word: it shows where it was and does nothing.
  const offline = row.place?.offline ? row.place.machine : null;
  const review = needs && !offline ? actions.onReview : undefined;
  const control = "pointer-events-auto";
  // The board's card leaves the latest update to the chat, so a column stays short to scan. A
  // card waiting on someone else says whom, on either.
  const said =
    row.waiting ||
    (needs || compact ? "" : row.update || (row.group === "Done" ? "" : briefLine(row.task)));
  const answers = !compact && needs && !selected && !offline && (
    <CardAnswers row={row} kind={kind} control={control} actions={actions} />
  );
  return (
    <li
      data-overview-card={row.group}
      data-overview-needs-row={needs ? "" : undefined}
      data-overview-offline={offline ? "" : undefined}
      data-overview-waiting={row.waiting ? "" : undefined}
      className={cn(
        "relative rounded-lg border",
        offline
          ? "bg-background opacity-60"
          : selected
            ? "border-ring/50 bg-muted"
            : "bg-background hover:bg-muted/50",
      )}
    >
      {offline ? null : review ? (
        <button
          type="button"
          onClick={(event) => review(row, event.currentTarget)}
          aria-label={`Review ${name}`}
          aria-haspopup="dialog"
          aria-expanded={selected}
          data-overview-row={row.group}
          data-overview-review={reviewKey(row)}
          className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      ) : (
        <button
          type="button"
          onClick={() => actions.onOpen(agent)}
          aria-label={`Open ${name}`}
          data-overview-row={row.group}
          className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      )}
      <div className="pointer-events-none relative flex min-w-0 items-start gap-2 px-3 py-2.5 text-ui">
        {!compact && (
          <span className="flex h-5 shrink-0 items-center">
            <RowWorkspace sessionId={agent.id} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex h-5 min-w-0 items-center gap-2">
            <NoticeChat
              title
              chat={{ workspace, label: name }}
              sessionId={agent.id}
              onOpen={offline ? undefined : () => actions.onOpen(agent)}
              className="flex-1"
            />
            {offline ? null : state === "working" ? (
              <span className="ml-auto flex shrink-0">
                <RowWorking />
              </span>
            ) : (
              state === "done" && (
                <span className="ml-auto flex shrink-0 items-center">
                  <SidebarDot dot="done" />
                </span>
              )
            )}
          </div>
          {needs && <NeedsLines row={row} name={name} kind={kind} compact={compact} />}
          {said && (
            <p
              className={cn(
                "mt-1 leading-5 break-words text-sidebar-foreground",
                !compact && unseenDone(row) ? "line-clamp-2" : "truncate",
              )}
            >
              {said}
            </p>
          )}
          {offline ? (
            <p className="mt-1.5 text-xs text-muted-foreground">{offline} is offline</p>
          ) : (
            <StateLine agent={agent} now={now} control={control} actions={actions} />
          )}
          {answers}
          <div
            className={cn(
              "flex min-w-0 items-center gap-1.5 text-[11px] leading-4 text-muted-foreground",
              !answers && "mt-1.5",
            )}
          >
            <span className="flex size-3.5 shrink-0 items-center justify-center opacity-80">
              <ProviderIcon provider={agent.provider} size={12} />
            </span>
            <span className="min-w-0 truncate">
              {agent.model
                ? modelName(agent.model)
                : (agent.providerLabel ?? agentProviderName(agent.provider))}
            </span>
            <ChatOwnerMark agent={agent} fallback={owner} />
          </div>
        </div>
      </div>
    </li>
  );
}

/**
 * Under Needs you: the attention dot and one plain sentence, then what exactly waits, quieter: the
 * command or file an approval would act on, in monospace, or the first instruction a paused queue
 * holds. The board's card keeps only the sentence, on one line.
 */
function NeedsLines({
  row,
  name,
  kind,
  compact,
}: {
  row: OverviewRow;
  name: string;
  kind: ReturnType<typeof needsKind>;
  compact: boolean;
}) {
  const { agent, needs } = row;
  const home = useHomePath();
  const short = (path: string) => {
    const relative = shortPath(path, [agent.directory], null);
    return relative === path ? home(path) : relative;
  };
  const explanation = useExplanation(
    agent,
    kind === "failed" ? "failed" : kind === "paused" ? "paused" : "request",
  );
  const sentence = needsSentence(
    row,
    name,
    explanation.status === "ready" ? explanation.text : null,
  );
  const exact =
    kind === "approval" && needs
      ? needs.verb
        ? `${needs.verb} ${needs.path ? short(needs.text) : needs.text}`
        : needs.text
      : "";
  const queued = kind === "paused" ? (agent.queue?.[0]?.text.trim() ?? "") : "";
  return (
    <>
      <p
        data-overview-needs=""
        className="mt-1 flex min-w-0 items-start leading-5 text-sidebar-foreground"
      >
        <span className="mr-1.5 inline-flex h-5 shrink-0 items-center">
          <SidebarDot dot="attention" />
        </span>
        <span className={cn("min-w-0", compact ? "truncate" : "break-words")}>{sentence}</span>
      </p>
      {!compact && exact && (
        // In full, wrapping as it must: Allow once is right under it, and nobody should allow
        // what they cannot read.
        <p
          data-overview-command=""
          className="mt-0.5 pl-3 font-mono text-xs leading-5 break-all whitespace-pre-wrap text-muted-foreground"
        >
          {exact}
        </p>
      )}
      {!compact && queued && (
        // The label stands apart from the message, which ends where the card does.
        <p data-overview-queued="" className="mt-0.5 flex min-w-0 gap-1 pl-3 text-xs leading-5">
          <span className="shrink-0 text-muted-foreground">Queued:</span>
          <span className="min-w-0 truncate text-sidebar-foreground">{queued}</span>
        </p>
      )}
    </>
  );
}

const REF =
  "mobile-hit-area inline-flex items-center gap-1 rounded text-xs text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** Files changed (opens Review changes), a sent pull request (opens Pull requests), then its age. */
function StateLine({
  agent,
  now,
  control,
  actions,
}: {
  agent: AgentInfo;
  now: number;
  control: string;
  actions: OverviewCardActions;
}) {
  const files = changedFiles(agent);
  const sent = agent.changes?.inPullRequest ?? 0;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
      {files > 0 && (
        <button
          type="button"
          className={cn(control, REF)}
          onClick={() => actions.onReviewChanges(agent)}
        >
          <FileDiff className="size-3.5" aria-hidden="true" />
          {changedFilesLabel(files)}
        </button>
      )}
      {sent > 0 && (
        <button type="button" className={cn(control, REF)} onClick={actions.onPullRequests}>
          <GitPullRequest className="size-3.5" aria-hidden="true" />
          In a pull request
        </button>
      )}
      <span className="text-xs text-muted-foreground tabular-nums">
        {shortAge(agent.updatedAt, now)}
      </span>
    </div>
  );
}

/**
 * The answers a Needs you card takes in place, from the left: Allow once and Decline for an
 * approval, Pick answer for a question (its review card, or the chat on a phone), Review queue for
 * a paused queue; Ask Supervisor stands apart at the right edge.
 */
function CardAnswers({
  row,
  kind,
  control,
  actions,
}: {
  row: OverviewRow;
  kind: ReturnType<typeof needsKind>;
  control: string;
  actions: OverviewCardActions;
}) {
  const { agent } = row;
  const request = agent.pending[0];
  const answer = actions.canAnswer(agent);
  return (
    <div className="my-2.5 flex flex-wrap items-center gap-x-5 gap-y-2">
      {kind === "approval" && request && (
        <QuickApproval agent={agent} pending={request} className={control} disabled={!answer} />
      )}
      {kind === "question" && (
        <Button
          size="xs"
          variant="outline"
          className={control}
          disabled={!answer}
          onClick={(event) => {
            const trigger = event.currentTarget
              .closest("li")
              ?.querySelector<HTMLButtonElement>("[data-overview-review]");
            if (actions.onReview && trigger) actions.onReview(row, trigger);
            else actions.onOpen(agent);
          }}
        >
          Pick answer
        </Button>
      )}
      {kind === "paused" && (
        <Button
          size="xs"
          variant="outline"
          className={control}
          onClick={() => actions.onOpen(agent)}
        >
          Review queue
        </Button>
      )}
      {actions.onAsk && (
        <button
          type="button"
          disabled={!actions.canAsk}
          onClick={() => actions.onAsk?.(agent)}
          className={cn(
            control,
            "mobile-hit-area ml-auto flex items-center gap-1 rounded text-xs text-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
          )}
        >
          <MessageCircle className="size-3.5" />
          <span className="[text-box:trim-both_cap_alphabetic]">Ask Supervisor</span>
        </button>
      )}
    </div>
  );
}

/**
 * Whose chat it is, at the model line's right: the bot's tile, or the round initial of the person
 * who started it, as the Share dialog and direct messages draw people.
 */
function ChatOwnerMark({ agent, fallback }: { agent: AgentInfo; fallback?: string | undefined }) {
  const access = useTeamAccess();
  const owner = chatOwner(agent);
  const bot = useBotOf(owner.kind === "bot" ? owner.botId : undefined);
  if (owner.kind === "bot")
    return bot ? (
      <span className="ml-auto flex shrink-0" title={bot.name} aria-label={`${bot.name}'s chat`}>
        <BotAvatar bot={bot} size={16} badge={false} />
      </span>
    ) : null;
  // A machine nobody else is on has only its owner's chats: there is no one to tell apart, unless
  // Overview lists other machines too, where it says whose each is (`fallback`).
  if (!access?.machineOwner && !fallback) return null;
  const name =
    owner.person && access?.machineOwner
      ? personName(owner.person, access)
      : (access?.machineOwner?.name ?? fallback);
  if (!name) return null;
  return (
    <span className="ml-auto flex shrink-0" title={name} aria-label={`${name}'s chat`}>
      <MemberAvatar member={{ kind: "person", name, color: "" }} size={16} />
    </span>
  );
}
