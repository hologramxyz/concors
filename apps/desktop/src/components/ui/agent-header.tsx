import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * The top of a conversation with an agent: its avatar centred in the reading column, its name under
 * it as plain text at 16, and, only when something needs the person, the attention pill (yellow
 * fill, ink text, as the Needs-you count). Nothing else. Related items sit 8 apart and the first
 * message starts 32 below (design-system/tokens.ts: layout).
 */
export function AgentHeader({
  avatar,
  name,
  attention,
  className,
}: {
  /** The agent's avatar from the existing size scale, or the button around it. */
  avatar: ReactNode;
  name: string;
  /** What needs the person, as the pill's text; leave out when nothing does. */
  attention?: string | undefined;
  className?: string;
}) {
  return (
    <div
      data-agent-header=""
      className={cn(
        "mx-auto flex w-full max-w-ds-reading min-w-0 flex-col items-center gap-ds-related pt-ds-group pb-ds-section text-center",
        className,
      )}
    >
      {avatar}
      <p data-agent-name="" className="max-w-full truncate ds-page-title text-fg-primary">
        {name}
      </p>
      {attention && (
        <span
          data-agent-attention=""
          className="inline-flex h-[18px] shrink-0 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention"
        >
          {attention}
        </span>
      )}
    </div>
  );
}
