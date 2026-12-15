import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * The top of a conversation with an agent, floating over it like an identity: its avatar (56)
 * centred in the reading column, its top 12 below the panel's top in the band of the 48px header
 * row (or under the row when the column is too narrow for both), its name in a small elevated pill
 * that overlaps the avatar's base (28 tall, 14px label, the raised surface with the floating
 * elevation, a pill as it is a label), and, only when something needs the person, the attention
 * pill (yellow fill, ink text, as the Needs-you count) 8 below. Nothing else. The first message
 * starts 16 below.
 */
export function AgentHeader({
  avatar,
  name,
  attention,
  className,
}: {
  /** The agent's avatar at 56, or the button around it. */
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
        "mx-auto flex w-full max-w-ds-reading min-w-0 flex-col items-center pb-ds-group text-center",
        className,
      )}
    >
      {avatar}
      <p
        data-agent-name=""
        className="relative -mt-ds-2 inline-flex h-(--ds-size-control) max-w-full min-w-0 items-center rounded-ds-pill bg-surface-raised px-ds-3 text-[length:var(--ds-font-size-14)] leading-(--ds-font-leading-14) font-medium text-fg-primary shadow-(--ds-shadow-floating)"
      >
        <span className="min-w-0 truncate">{name}</span>
      </p>
      {attention && (
        <span
          data-agent-attention=""
          className="mt-ds-related inline-flex h-[18px] shrink-0 items-center rounded-ds-pill bg-attention px-ds-2 text-xs font-medium text-on-attention"
        >
          {attention}
        </span>
      )}
    </div>
  );
}
