import { useMemo } from "react";
import { Lock, UserPlus, Users } from "lucide-react";
import type { AgentInfo } from "@concors/protocol";
import { cn } from "cn";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { canAdminWorkspace, initial, useTeamAccess } from "./access";
import { accessLine, accessSummary, chatAccess, type ChatAccessPerson } from "./chat-access";
import { useMachineShares } from "./machine-shares";
import { useShareContext } from "./share-context";

/**
 * One chat's own sharing, beside its name in its pane header (and its tab on the phone): the
 * faces of who can see it, or Only me. Whoever may share the workspace opens this chat's Share
 * dialog from it, and from an empty one a plain Share button. The workspace's own Share stays in
 * the workspace header and its sidebar menu, so the two levels never look like one.
 */
export function ChatAccessBadge({
  agent,
  workspace,
  onShare,
  className,
}: {
  agent: AgentInfo;
  workspace: string;
  /** Opens this chat's Share dialog; without it (the phone) the badge only shows. */
  onShare?: (() => void) | undefined;
  className?: string;
}) {
  const access = useTeamAccess();
  const context = useShareContext();
  const canShare = !!context && !!onShare && canAdminWorkspace(access, agent.projectId);
  const shares = useMachineShares(context?.machineId, canShare);
  const summary = useMemo(() => chatAccess(agent, { shares, access }), [agent, shares, access]);
  if (!summary) return null;
  const label = accessSummary(summary, workspace);
  const people = summary.kind === "shared" ? summary.people : [];
  if (summary.kind === "shared" && !people.length) {
    if (!canShare) return null;
    return (
      <SidebarTooltip place="title-bar" content={`Share ${agent.name}`}>
        <button
          type="button"
          aria-label={`Share ${agent.name}`}
          data-chat-access="none"
          onClick={onShare}
          className={cn(
            "flex shrink-0 items-center rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
            className,
          )}
        >
          <UserPlus className="size-3.5" aria-hidden="true" />
        </button>
      </SidebarTooltip>
    );
  }
  const shown = people.slice(0, 3);
  const inner =
    summary.kind === "only-me" ? (
      <>
        <Lock className="size-3" aria-hidden="true" />
        <span>Only me</span>
      </>
    ) : (
      <span className="flex items-center -space-x-1">
        {shown.map((person) => (
          <Face key={person.key} person={person} />
        ))}
        {people.length > shown.length && (
          <span className="inline-flex size-5 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-foreground tabular-nums ring-2 ring-background">
            +{people.length - shown.length}
          </span>
        )}
      </span>
    );
  const tooltip =
    summary.kind === "only-me" ? (
      label
    ) : (
      <div className="flex flex-col gap-0.5">
        {people.map((person) => (
          <p key={person.key}>{accessLine(person, workspace)}</p>
        ))}
      </div>
    );
  const look = cn(
    "flex shrink-0 items-center gap-1 rounded-md px-1 py-0.5 text-xs text-muted-foreground",
    className,
  );
  return (
    <SidebarTooltip place="title-bar" content={tooltip}>
      {canShare ? (
        <button
          type="button"
          aria-label={`${label}. Share ${agent.name}`}
          data-chat-access={summary.kind}
          onClick={onShare}
          className={cn(look, "hover:bg-muted hover:text-foreground")}
        >
          {inner}
        </button>
      ) : (
        <span role="img" aria-label={label} data-chat-access={summary.kind} className={look}>
          {inner}
        </span>
      )}
    </SidebarTooltip>
  );
}

/** A face as the workspace header draws one: the initial, or the team's mark for everyone. */
function Face({ person }: { person: ChatAccessPerson }) {
  return (
    <span
      aria-hidden="true"
      data-access-role={person.role}
      className="inline-flex size-5 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-foreground ring-2 ring-background"
    >
      {person.kind === "team" ? <Users className="size-3" /> : initial(person.name)}
    </span>
  );
}
