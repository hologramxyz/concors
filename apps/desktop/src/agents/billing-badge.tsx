import { Popover } from "radix-ui";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import type { AgentInfo } from "@concors/protocol";
import { billingView } from "./billing";
import { ControlTooltip } from "./control-tooltip";

/**
 * A warning that the chat's turns are charged per token to an API key, as its harness reports it,
 * so a key left in the environment is not found on a bill: the attention pill. A subscription shows
 * nothing.
 */
export function BillingBadge({ agent }: { agent: AgentInfo }) {
  const view = billingView(agent.controls?.billing);
  const [open, setOpen] = useState(false);
  if (!view) return null;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <ControlTooltip text={view.detail} hidden={open}>
        <Popover.Trigger
          type="button"
          aria-label={`Billing: ${view.label}`}
          className="agent-control agent-control-value agent-control-warning"
        >
          <KeyRound aria-hidden="true" className="size-ds-icon-xs shrink-0" />
          <span className="truncate">{view.label}</span>
        </Popover.Trigger>
      </ControlTooltip>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 max-w-72 rounded-lg border bg-popover p-3 text-ui text-popover-foreground shadow-md"
        >
          <p className="font-medium">Billed per token</p>
          <p className="mt-1 text-muted-foreground">{view.detail}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
