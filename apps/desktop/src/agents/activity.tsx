import { formatDuration } from "./duration";
import { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { useStartingProvider } from "./default-provider";
import { ProviderIcon } from "./provider-icon";
import { useAgents } from "./context";
import { IconBadge } from "@/components/ui/icon-badge";
import { AGENT_DOT_COLOR, chatAgentStatus, type AgentStatus } from "./agent-status";

/**
 * Spins as a whole, the faint ring with its arc: the ring is round, so turning it shows nothing,
 * and WebKit (the Mac and iPhone webviews) moves a whole element without laying the page out
 * again. Spinning a group inside the SVG instead made WebKit lay out the entire window on every
 * frame, a whole core with long chats on screen.
 */
// On the icon system's 24 grid with its 1.5px stroke at every size (drawn without scaling).
export function AgentLoadingIcon({ className = "size-ds-icon-sm" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={`${className} animate-spin text-fg-primary [animation-duration:1.4s] motion-reduce:animate-none`}
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
        opacity="0.2"
      />
      <path
        d="M12 3a9 9 0 0 1 9 9"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * A chat pane's agent as its tab shows it: the provider logo with the same status badge, so an agent
 * that finished, failed or waits for an answer is marked on its pane too, and both clear together.
 */
/** A chat's mark before its session starts: the provider its prompt box starts with. */
export function StartingChatIcon() {
  const provider = useStartingProvider();
  return provider ? (
    <ProviderIcon provider={provider} />
  ) : (
    <MessageSquare className="size-ds-icon-sm text-fg-secondary" aria-hidden="true" />
  );
}

export function AgentPaneIcon({ sessionId }: { sessionId: string | null }) {
  const agent = useAgents().find((a) => a.id === sessionId);
  if (!agent)
    return (
      <span className="mx-1 flex size-5 shrink-0 items-center justify-center">
        <StartingChatIcon />
      </span>
    );
  const status = chatAgentStatus(agent);
  return (
    <span
      className="mx-1 flex shrink-0"
      title={agent.settings?.model ?? agent.model ?? status.providerName}
    >
      <AgentStatusIcon
        agent={status}
        surface="bg-background ring-background"
        runningTestId="pane-agent-loading"
      />
    </span>
  );
}

/**
 * Provider logo with its agent's state: the system badge (IconBadge) on its top-right corner, or a
 * spinner at its foot while the agent works.
 */
export function AgentStatusIcon({
  agent,
  label = `Agent status: ${agent.status}`,
  surface = "bg-sidebar ring-sidebar",
  runningTestId,
}: {
  agent: Pick<AgentStatus, "provider" | "status" | "running" | "dot">;
  label?: string;
  /** Background of whatever the icon sits on, so the badge cuts cleanly into the logo. */
  surface?: string;
  /** Marks the badge while the agent works, for tests that follow a particular icon. */
  runningTestId?: string;
}) {
  return (
    <span
      role="img"
      aria-label={label}
      className="relative flex size-5 shrink-0 items-center justify-center"
    >
      {/* No badge while it sits idle, so a mark always means something. */}
      <span
        aria-hidden="true"
        data-provider={agent.provider}
        data-agent-status-badge={!agent.running && agent.dot ? "" : undefined}
        className="relative flex"
      >
        <ProviderIcon provider={agent.provider} />
        {!agent.running && agent.dot && (
          <IconBadge color={AGENT_DOT_COLOR[agent.dot]} surface={surface} />
        )}
      </span>
      {agent.running && (
        <span
          data-agent-status-badge
          data-testid={runningTestId}
          className={`absolute -right-1 -bottom-1 flex size-[10px] items-center justify-center rounded-full ring-1 ${surface}`}
        >
          <AgentLoadingIcon className="size-ds-icon-xs" />
        </span>
      )}
    </span>
  );
}

// Clockwise order in a two-column cell. Drawing the dots keeps their size and alignment
// independent of the system's Braille fallback font. Only opacity changes while the agent works.
const brailleOrder = [0, 1, 5, 2, 4, 3];
const brailleStepMs = 150;

export function BrailleSpinner() {
  return (
    <span
      aria-hidden="true"
      className="braille-spinner inline-grid h-[1lh] w-4 shrink-0 place-content-center gap-[2px] text-muted-foreground [contain:strict]"
    >
      {brailleOrder.map((step) => (
        <span
          key={step}
          style={{
            animationDuration: `${brailleOrder.length * brailleStepMs}ms`,
            animationDelay: `${(step - brailleOrder.length) * brailleStepMs}ms`,
          }}
        />
      ))}
    </span>
  );
}

/** How long since `startedAt`, ticking once a second; nothing without a start. */
export function Elapsed({ startedAt }: { startedAt?: string | null | undefined }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  const elapsed = startedAt ? (now - Date.parse(startedAt)) / 1000 : null;
  if (elapsed === null || !Number.isFinite(elapsed)) return null;
  return (
    <span aria-label="Elapsed time" className="shrink-0 text-xs text-muted-foreground tabular-nums">
      {formatDuration(elapsed)}
    </span>
  );
}

export function Activity({
  children,
  startedAt,
}: {
  children: React.ReactNode;
  startedAt?: string | null;
}) {
  return (
    <div role="status" className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
      <BrailleSpinner />
      <Elapsed startedAt={startedAt} />
      <span className="agent-shimmer">{children}</span>
    </div>
  );
}
