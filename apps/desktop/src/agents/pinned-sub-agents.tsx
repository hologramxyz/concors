import { Bot, PanelRightOpen } from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Reveal } from "@/components/ui/reveal";
import { formatDuration } from "./duration";
import type { RunningSubAgent } from "./running-sub-agents";
import { stepCount, subAgentLabel } from "./running-sub-agents";
import type { SubAgentTarget } from "./sub-agent-context";
import { useElapsed } from "./use-elapsed";
import { quietSubAgentStep } from "./tool-label";

/**
 * The chat's sub-agents that are working now, held above the composer so they stay in view however
 * far the timeline has scrolled. Each opens its details beside the chat. One leaves as soon as it
 * finishes, fails or is interrupted; its card in the timeline then shows how it ended. The strip
 * does not depend on the scroll position, so scrolling never moves the composer.
 */
export function PinnedSubAgents({
  agents,
  open,
  onOpen,
  onClose,
}: {
  agents: readonly RunningSubAgent[];
  /** What the side panel shows now, so pressing that sub-agent again closes it. */
  open: SubAgentTarget | null;
  onOpen: (target: SubAgentTarget) => void;
  onClose: () => void;
}) {
  if (!agents.length) return null;
  return (
    <section
      aria-label="Sub-agents"
      className="chat-scroll max-h-40 overflow-y-auto rounded-ds-md bg-surface-raised"
    >
      {agents.map((agent) => {
        const selected = !!open && (open.childId ?? open.item.id) === agent.key;
        return (
          <PinnedRow
            key={agent.key}
            agent={agent}
            selected={selected}
            onPress={() =>
              selected
                ? onClose()
                : onOpen({ item: agent.item, childId: agent.childId, index: agent.index })
            }
          />
        );
      })}
    </section>
  );
}

function PinnedRow({
  agent,
  selected,
  onPress,
}: {
  agent: RunningSubAgent;
  selected: boolean;
  onPress: () => void;
}) {
  const elapsed = useElapsed(agent.item.createdAt, true);
  const current = agent.steps.findLast((step) => step.status === "running");
  const label = subAgentLabel(agent.item.presentation?.agentType, agent.index);
  const summary = [stepCount(agent.steps), elapsed > 0 ? formatDuration(elapsed) : null].filter(
    Boolean,
  );
  return (
    <SidebarTooltip place="above" content={selected ? "Close details" : "Open details"}>
      <button
        type="button"
        aria-pressed={selected}
        data-pinned-sub-agent={agent.key}
        data-sub-agent-state="running"
        onClick={onPress}
        className={`flex w-full min-w-0 items-start gap-ds-2 p-ds-3 text-left ${selected ? "bg-fill-active" : "hover:bg-fill-hover"}`}
      >
        <span
          aria-hidden="true"
          className="mt-px flex size-4 shrink-0 animate-pulse items-center justify-center rounded bg-primary text-primary-foreground motion-reduce:animate-none"
        >
          <Bot className="size-ds-icon-xs" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-ds-1">
          <span className="flex min-w-0 items-center gap-ds-2 text-xs">
            <span className="shrink-0 font-medium">{label}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{agent.task}</span>
            {summary.length > 0 && (
              <span className="flex shrink-0 gap-2 text-muted-foreground tabular-nums">
                {summary.map((part) => (
                  <span key={part}>{part}</span>
                ))}
              </span>
            )}
          </span>
          <Reveal as="span" show={!!current}>
            {current && (
              <span className="truncate text-xs text-muted-foreground">
                {quietSubAgentStep(current) ?? (
                  <>
                    {current.title}
                    {current.text ? ` ${current.text}` : ""}
                  </>
                )}
              </span>
            )}
          </Reveal>
        </span>
        <PanelRightOpen
          aria-hidden="true"
          className="mt-px size-ds-icon-xs shrink-0 text-fg-secondary"
        />
      </button>
    </SidebarTooltip>
  );
}
