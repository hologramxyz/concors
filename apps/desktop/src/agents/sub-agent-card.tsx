import { EmptyState } from "@/components/ui/empty-state";
import { useContext, useRef, useState } from "react";
import { Bot, Check, ChevronRight, PanelRightOpen, X } from "lucide-react";
import type { AgentActivityStep, AgentItem } from "@concors/protocol";
import { BrailleSpinner } from "./activity";
import { formatDuration } from "./duration";
import { AgentMarkdown, CopyButton } from "./markdown";
import {
  FAILED_SUB_AGENT,
  STOPPED_SUB_AGENT,
  stepCount,
  subAgentLabel,
} from "./running-sub-agents";
import {
  LIVE_SUB_AGENT,
  PinnedRowsContext,
  SubAgentStepsContext,
  SubAgentViewContext,
} from "./sub-agent-context";
import { Reveal, RevealItems, useRevealItem } from "@/components/ui/reveal";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useElapsed } from "./use-elapsed";
import { quietSubAgentStep, toolDisplayName } from "./tool-label";

const LIVE = LIVE_SUB_AGENT;

// Copy shows as a message's does: on hover or focus, and always where there is no hover.
const SHOWN =
  "opacity-0 transition-opacity motion-reduce:transition-none [@media(hover:none)]:opacity-100";
const ON_CARD = `${SHOWN} group-focus-within/sub-agent:opacity-100 group-hover/sub-agent:opacity-100`;
const ON_AGENT = `${SHOWN} group-focus-within/agent:opacity-100 group-hover/agent:opacity-100`;

/**
 * A sub-agent a turn started: one quiet row, as a tool call is, naming its kind and task. While
 * it works, the step it is on shows underneath; opening the row lists the steps it took and what
 * it reported back.
 */
export function SubAgentCard({
  item,
  running: turnRunning,
}: {
  item: AgentItem;
  /** Whether it runs as part of a turn still in progress. */
  running: boolean;
}) {
  const [open, setOpen] = useState(false);
  const data = item.presentation;
  // One sent to the background outlives its turn, and is live until it reports its own end.
  // The strip above the composer holds the ones still working; this row keeps those that ended.
  const ended = useContext(PinnedRowsContext).get(item.id);
  const all = (data?.children ?? []).map((child, index) => ({ child, index }));
  const shown = ended ? all.filter(({ child }) => ended.includes(child.id)) : all;
  const several = all.length > 1;
  const running = !ended && (turnRunning || (!!data?.background && item.status === "running"));
  const steps = (useContext(SubAgentStepsContext).get(item.id) ?? data?.activity ?? []).filter(
    (step) => !ended || (!!step.childId && ended.includes(step.childId)),
  );
  const children = shown.map(({ child }) => child);
  // A call that waited to the end completed, whatever became of those it waited on, and one with
  // siblings still working has not ended: the sub-agents shown say how they ended themselves.
  // One that was stopped did not go wrong: only an error marks the row.
  const endedBadly = shown.some(
    ({ child }) => FAILED_SUB_AGENT.test(child.status) && !STOPPED_SUB_AGENT.test(child.status),
  );
  const failed = item.status === "failed" || endedBadly;
  const stopped =
    !failed &&
    (item.status === "interrupted" ||
      shown.some(({ child }) => STOPPED_SUB_AGENT.test(child.status)));
  const elapsed = useElapsed(item.createdAt, running);
  const current = running ? steps.findLast((step) => step.status === "running") : undefined;
  const label = subAgentLabel(
    data?.agentType,
    ended && shown.length === 1 ? shown[0]?.index : undefined,
  );
  const summary = [
    stepCount(steps),
    running && elapsed > 0 ? formatDuration(elapsed) : null,
  ].filter(Boolean);
  return (
    <article
      data-tool-status={item.status}
      data-sub-agent={item.id}
      aria-busy={running}
      aria-label="Sub-agent activity"
      data-panel
      className="group/sub-agent overflow-clip rounded-ds-md bg-surface-raised"
    >
      <div className="flex items-start">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-ds-2 p-ds-3 text-left"
        >
          {/* A robot badge sets sub-agents apart from the tool calls around them. */}
          <span
            data-sub-agent-badge
            aria-hidden="true"
            className={`flex size-5 shrink-0 items-center justify-center rounded-ds-sm ${
              failed ? "bg-destructive text-white" : "bg-primary text-primary-foreground"
            } ${running ? "animate-pulse" : ""}`}
          >
            <Bot className="size-ds-icon-xs" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-ds-1">
            <span className="flex min-w-0 items-center gap-2 text-sm">
              <span className={`shrink-0 font-medium ${running ? "agent-shimmer" : ""}`}>
                {label}
              </span>
              <span
                className={`min-w-0 flex-1 truncate text-muted-foreground ${running ? "agent-shimmer" : ""}`}
              >
                {item.text}
              </span>
              {summary.length > 0 && (
                <span className="flex shrink-0 gap-2 text-xs text-muted-foreground tabular-nums">
                  {summary.map((part) => (
                    <span key={part}>{part}</span>
                  ))}
                </span>
              )}
              {(failed || stopped) && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {failed ? "failed" : "interrupted"}
                </span>
              )}
              <ChevronRight
                className={`size-ds-icon-xs shrink-0 text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
              />
            </span>
            <Reveal as="span" show={!!current}>
              {current && (
                <span
                  data-sub-agent-current
                  className="truncate pt-0.5 text-xs text-muted-foreground"
                  title={
                    quietSubAgentStep(current) ??
                    `${toolDisplayName(current.title)} ${current.text}`
                  }
                >
                  {quietSubAgentStep(current) ?? (
                    <>
                      {toolDisplayName(current.title)}
                      {current.text ? ` ${current.text}` : ""}
                    </>
                  )}
                </span>
              )}
            </Reveal>
          </span>
        </button>
        {!several && children[0] && (
          // One text line tall, so both sit level with the name and the step count.
          <div className="my-ds-3 flex h-lh shrink-0 items-center text-sm">
            {children[0].message && (
              <span className={`flex ${ON_CARD}`}>
                <CopyButton label="Copy sub-agent report" text={children[0].message} />
              </span>
            )}
            <OpenConversation
              item={item}
              childId={children[0].id}
              className="mx-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <PanelRightOpen className="size-ds-icon-sm" />
            </OpenConversation>
          </div>
        )}
      </div>
      <Reveal show={open}>
        {/* On the left edge of the name above: past the card's padding, the badge and its gap. */}
        <div className="space-y-ds-3 pr-ds-3 pb-ds-3 pl-[calc(var(--ds-space-3)+var(--spacing)*5+var(--ds-space-2))]">
          {several ? (
            shown.map(({ child, index }) => (
              <section
                key={child.id}
                aria-label={`Sub-agent ${index + 1}`}
                className="group/agent space-y-1.5"
              >
                <div className="flex min-h-7 items-center gap-2 text-xs text-muted-foreground">
                  {LIVE.includes(child.status) ? (
                    <BrailleSpinner />
                  ) : (
                    <Bot className="size-ds-icon-xs" />
                  )}
                  Agent {index + 1}
                  <span className="ml-auto">{child.status}</span>
                  {child.message && (
                    <span className={`flex ${ON_AGENT}`}>
                      <CopyButton label="Copy sub-agent report" text={child.message} />
                    </span>
                  )}
                </div>
                <Steps flush steps={steps.filter((step) => step.childId === child.id)} />
                <Answer message={child.message} done={!LIVE.includes(child.status)} />
                <OpenConversation
                  item={item}
                  childId={child.id}
                  index={index}
                  className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                >
                  Open agent details
                </OpenConversation>
              </section>
            ))
          ) : (
            <>
              <Steps flush steps={steps} />
              {!steps.length &&
                (running ? (
                  <p className="text-xs text-muted-foreground">Starting…</p>
                ) : (
                  <EmptyState compact title="No steps reported" inset="flush" />
                ))}
              <Answer message={children[0]?.message} done={!running} />
            </>
          )}
        </div>
      </Reveal>
    </article>
  );
}

export function Steps({
  steps,
  flush = false,
}: {
  steps: readonly AgentActivityStep[];
  /** In the card, on the same left edge as its name and answer, with no line beside them. */
  flush?: boolean;
}) {
  if (!steps.length) return null;
  return (
    <ol aria-label="Steps" className={flush ? "space-y-1" : "space-y-1 border-l pl-3"}>
      <RevealItems>
        {steps.map((step) => (
          <Step key={step.id} step={step} />
        ))}
      </RevealItems>
    </ol>
  );
}

function Step({ step }: { step: AgentActivityStep }) {
  const row = useRef<HTMLLIElement>(null);
  useRevealItem(row);
  return (
    <li
      ref={row}
      data-step-status={step.status}
      className="flex min-w-0 items-center gap-2 text-xs"
    >
      <span className="flex size-3.5 shrink-0 items-center justify-center">
        {step.status === "running" ? (
          <BrailleSpinner />
        ) : step.status === "failed" ? (
          <X className="size-ds-icon-xs text-status-danger-mark" aria-label="Failed" />
        ) : (
          <Check className="size-ds-icon-xs text-fg-secondary" aria-label="Done" />
        )}
      </span>
      <span className="w-28 shrink-0 truncate font-medium">{toolDisplayName(step.title)}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">{step.text}</span>
    </li>
  );
}

/** What the sub-agent reported back, under its steps in the card. */
function Answer({ message, done }: { message: string | null | undefined; done: boolean }) {
  return (
    <Reveal show={!!message}>
      {message && (
        <div className="space-y-1">
          {!done && <p className="text-xs text-muted-foreground">Latest update</p>}
          <div className="text-sm">
            <AgentMarkdown>{message}</AgentMarkdown>
          </div>
        </div>
      )}
    </Reveal>
  );
}

/** What the sub-agent reported back, in its own panel. */
export function Report({ message, done }: { message: string | null | undefined; done: boolean }) {
  return (
    <Reveal show={!!message}>
      {message && (
        <div className="space-y-1">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            {done ? "Result" : "Latest update"}
            <CopyButton label="Copy sub-agent report" text={message} />
          </p>
          <div className="text-sm">
            <AgentMarkdown>{message}</AgentMarkdown>
          </div>
        </div>
      )}
    </Reveal>
  );
}

/** Opens the sub-agent's progress and conversation beside the chat. */
function OpenConversation({
  item,
  childId,
  index,
  className,
  children,
}: {
  item: AgentItem;
  childId: string;
  index?: number | undefined;
  className: string;
  children: React.ReactNode;
}) {
  const open = useContext(SubAgentViewContext);
  if (!open) return null;
  return (
    <SidebarTooltip place="above" content="Open details">
      <button
        type="button"
        aria-label={index === undefined ? "Open agent details" : `Open agent ${index + 1} details`}
        className={className}
        onClick={() => open({ item, childId, index })}
      >
        {children}
      </button>
    </SidebarTooltip>
  );
}
