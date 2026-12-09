import { useLayoutEffect, useState } from "react";
import { Bot, Check, PanelRightOpen, X } from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { formatDuration } from "./duration";
import type { RunningSubAgent } from "./running-sub-agents";
import { stepCount, subAgentLabel } from "./running-sub-agents";
import type { SubAgentTarget } from "./sub-agent-context";
import { useElapsed } from "./use-elapsed";
import { quietSubAgentStep } from "./tool-label";

/**
 * The chat's sub-agents, held above the composer so they stay in view once the timeline has moved
 * on from the rows that started them (one whose row is on screen is not repeated here): those
 * working now, and its latest batch's finished ones, quieter, so their results can be checked
 * without scrolling back. Each opens its details beside the chat. A newer batch takes the place of
 * the older one's finished sub-agents.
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
  const inView = useCardsInView(agents.map((agent) => agent.item.id));
  // A sub-agent whose own card is on screen in the timeline needs no second copy here.
  const shown = agents.filter((agent) => !inView.has(agent.item.id));
  if (!shown.length) return null;
  return (
    <section
      aria-label="Sub-agents"
      className="chat-scroll max-h-40 divide-y overflow-y-auto rounded-xl border bg-muted/50"
    >
      {shown.map((agent) => {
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

/** Whether at least half of `card` shows inside the scrolling areas around it. */
function mostlyInView(card: Element): boolean {
  const rect = card.getBoundingClientRect();
  if (!rect.height) return false;
  let top = Math.max(rect.top, 0);
  let bottom = Math.min(rect.bottom, window.innerHeight);
  for (let parent = card.parentElement; parent; parent = parent.parentElement) {
    if (!/(auto|scroll|hidden|clip)/.test(getComputedStyle(parent).overflowY)) continue;
    const box = parent.getBoundingClientRect();
    top = Math.max(top, box.top);
    bottom = Math.min(bottom, box.bottom);
  }
  return bottom - top >= rect.height / 2;
}

/**
 * Which of these sub-agents' cards in the timeline are at least half in view now. Cards come and
 * go as the timeline streams and pages, so they are looked up again, at most once a frame, whenever
 * the page changes. A card's ID is its provider item's, which no two chats share.
 */
function useCardsInView(ids: readonly string[]): ReadonlySet<string> {
  const [inView, setInView] = useState<ReadonlySet<string>>(() => new Set());
  const key = [...new Set(ids)].join(" ");
  useLayoutEffect(() => {
    if (!key) return;
    const find = () =>
      key
        .split(" ")
        .flatMap((id) => [...document.querySelectorAll(`[data-sub-agent="${CSS.escape(id)}"]`)]);
    const visible = new Set<Element>();
    const publish = () =>
      setInView(
        new Set(
          [...visible].flatMap((card) =>
            card.isConnected ? [(card as HTMLElement).dataset["subAgent"] ?? ""] : [],
          ),
        ),
      );
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting && mostlyInView(entry.target)) visible.add(entry.target);
          else visible.delete(entry.target);
        publish();
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    const watched = new Set<Element>();
    const watch = () => {
      for (const card of watched)
        if (!card.isConnected) {
          observer.unobserve(card);
          watched.delete(card);
          visible.delete(card);
        }
      for (const card of find())
        if (!watched.has(card)) {
          watched.add(card);
          observer.observe(card);
        }
    };
    // Settled before the first paint, so the strip does not show a copy for a frame, then hide it.
    for (const card of find()) if (mostlyInView(card)) visible.add(card);
    publish();
    watch();
    let frame: number | null = null;
    const changes = new MutationObserver(() => {
      frame ??= requestAnimationFrame(() => {
        frame = null;
        watch();
        publish();
      });
    });
    changes.observe(document.body, { childList: true, subtree: true });
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      changes.disconnect();
      observer.disconnect();
    };
  }, [key]);
  return inView;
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
  const finished = agent.finished;
  const elapsed = useElapsed(agent.item.createdAt, !finished);
  const current = finished ? undefined : agent.steps.findLast((step) => step.status === "running");
  const label = subAgentLabel(agent.item.presentation?.agentType, agent.index);
  // A finished one's running time would only keep counting; its state says enough.
  const summary = [
    stepCount(agent.steps),
    finished
      ? finished === "failed"
        ? "Failed"
        : "Done"
      : elapsed > 0
        ? formatDuration(elapsed)
        : null,
  ].filter(Boolean);
  return (
    <SidebarTooltip place="above" content={selected ? "Close details" : "Open details"}>
      <button
        type="button"
        aria-pressed={selected}
        data-pinned-sub-agent={agent.key}
        data-sub-agent-state={finished ?? "running"}
        onClick={onPress}
        className={`flex w-full min-w-0 items-start gap-2 px-3 py-1.5 text-left ${selected ? "bg-muted" : "hover:bg-muted/70"}`}
      >
        {finished ? (
          <span
            aria-hidden="true"
            className={`mt-px flex size-4 shrink-0 items-center justify-center rounded ${finished === "failed" ? "text-destructive" : "text-muted-foreground"}`}
          >
            {finished === "failed" ? <X className="size-3" /> : <Check className="size-3" />}
          </span>
        ) : (
          <span
            aria-hidden="true"
            className="mt-px flex size-4 shrink-0 animate-pulse items-center justify-center rounded bg-primary text-primary-foreground motion-reduce:animate-none"
          >
            <Bot className="size-3" />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-2 text-xs">
            <span className={`shrink-0 font-medium ${finished ? "text-muted-foreground" : ""}`}>
              {label}
            </span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{agent.task}</span>
            {summary.length > 0 && (
              <span className="flex shrink-0 gap-2 text-muted-foreground tabular-nums">
                {summary.map((part) => (
                  <span key={part}>{part}</span>
                ))}
              </span>
            )}
          </span>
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
        </span>
        <PanelRightOpen
          aria-hidden="true"
          className="mt-px size-3.5 shrink-0 text-muted-foreground"
        />
      </button>
    </SidebarTooltip>
  );
}
