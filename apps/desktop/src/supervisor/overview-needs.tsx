import { useId } from "react";
import {
  CircleAlert,
  CircleHelp,
  ChevronDown,
  ChevronUp,
  ListRestart,
  MessageCircle,
  ShieldCheck,
  X,
} from "lucide-react";
import { approvalDetails } from "@/agents/approval-details";
import { approvalParts, approvalSummary } from "@/agents/approval-summary";
import { ApprovalDetailsView } from "@/agents/pending-input";
import { Button } from "@/components/ui/button";
import type { OverviewRow } from "./overview-model";
import { QuickApproval } from "./quick-approval";
import { supervisorAgentName } from "./reference-context";

export type NeedsRow = OverviewRow & { needs: NonNullable<OverviewRow["needs"]> };

const icons = {
  Approval: ShieldCheck,
  Question: CircleHelp,
  Input: MessageCircle,
  Failure: CircleAlert,
  "Paused queue": ListRestart,
};

export function NeedsItem({
  row,
  expanded,
  onReview,
}: {
  row: NeedsRow;
  expanded: boolean;
  onReview: (trigger: HTMLButtonElement) => void;
}) {
  const { title, summary, kind } = row.needs;
  const name = supervisorAgentName(row.agent);
  const Icon = icons[kind];
  const description = useId();
  return (
    <li className="supervisor-row-enter">
      <button
        type="button"
        data-overview-needs=""
        aria-label={`${title} — ${name}`}
        aria-describedby={description}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        onClick={(event) => onReview(event.currentTarget)}
        className="flex w-full items-start gap-2 rounded-md px-2 py-2 text-left text-ui outline-none hover:bg-sidebar-accent/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-sidebar-accent/70"
      >
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 break-words">
          <span className="block font-medium">{title}</span>
          <span className="block text-xs text-muted-foreground">{name}</span>
          <span id={description} className="mt-1 block text-xs leading-5 text-muted-foreground">
            {summary}
          </span>
        </span>
      </button>
    </li>
  );
}

export function NeedsCard({
  row,
  workspace,
  index,
  total,
  onNavigate,
  onClose,
  onOpenChat,
  onAsk,
  canAsk,
}: {
  row: NeedsRow;
  workspace: string;
  index: number;
  total: number;
  onNavigate: (offset: number) => void;
  onClose: () => void;
  onOpenChat: () => void;
  onAsk: (() => void) | undefined;
  canAsk: boolean;
}) {
  const { agent, needs } = row;
  const pending = agent.pending[0]?.kind === "approval" ? agent.pending[0] : undefined;
  const review = pending ? approvalDetails(pending)?.view : undefined;
  const approval = pending && !review ? approvalSummary(pending) : "";
  const grants = pending && review ? approvalParts(pending).grants : [];
  const Icon = icons[needs.kind];
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center gap-1">
        <span role="status" className="mr-auto text-xs text-muted-foreground">
          Needs you · {index + 1} of {total}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Previous item"
          disabled={index === 0}
          onClick={() => onNavigate(-1)}
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Next item"
          disabled={index === total - 1}
          onClick={() => onNavigate(1)}
        >
          <ChevronDown />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close review" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div>
        <h3 className="flex items-start gap-2 text-base font-medium break-words">
          <Icon aria-hidden="true" className="mt-1 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0">{needs.title}</span>
        </h3>
        <p className="mt-1 text-xs break-words text-muted-foreground">
          {[workspace, supervisorAgentName(agent)].filter(Boolean).join(" / ")}
        </p>
      </div>
      <div key={needs.key} className="space-y-2 text-sm leading-5 break-words">
        <p>{needs.summary}</p>
        {needs.detail && !needs.summary.includes(needs.detail.trim()) && (
          <p className="whitespace-pre-wrap">{needs.detail}</p>
        )}
        {needs.context.map(
          ({ label, text }) =>
            !needs.summary.includes(`${label}: ${text}`) && (
              <p key={label} className="text-muted-foreground">
                <span className="font-medium">{label}:</span> {text}
              </p>
            ),
        )}
        {review && <ApprovalDetailsView view={review} />}
        {approval && (
          <pre className="rounded-md border bg-background p-2 text-xs break-words whitespace-pre-wrap">
            {approval}
          </pre>
        )}
        {grants.map((grant, i) => (
          <p key={i} className="text-xs text-muted-foreground">
            {grant}
          </p>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {pending && <QuickApproval key={pending.id} agent={agent} pending={pending} />}
        {onAsk && (
          <Button variant="ghost" size="xs" disabled={!canAsk} onClick={onAsk}>
            <MessageCircle />
            Ask Supervisor
          </Button>
        )}
        <Button variant="outline" size="xs" className="ml-auto" onClick={onOpenChat}>
          Open chat
        </Button>
      </div>
    </div>
  );
}
