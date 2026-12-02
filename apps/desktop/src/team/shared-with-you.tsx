import { useContext } from "react";
import type { SharedMachine } from "@concors/api-client";
import type { AgentInfo, RemoteChat } from "@concors/protocol";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { SidebarSection } from "@/components/sidebar-section";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { CompactLayoutContext } from "@/components/compact-layout";
import { ProjectImage } from "@/workspace/project-image";
import { RowDot, RowWorking } from "@/workspace/sidebar-tabs";
import { chatState, useMinuteClock } from "@/workspace/sidebar-rows";
import { chatAgentStatus } from "@/agents/agent-status";
import { shortAge } from "@/lib/format-date";
import { initial } from "./access";
import { useConnectionAgents, useSharedConnection, useSharedWithMe } from "./remote-connection";
import { machineOf, sharedHost, sharedWorkspaces } from "./shared";

/*
 * "Shared with you" in the sidebar: the workspaces and chats teammates shared from their own
 * machines, each with its owner's initial, under the machine they run on. Nothing shows until
 * something is shared, so someone working alone sees no change. A chat opens beside what is in
 * view (`onOpenChat`); a workspace opens that machine on it (`onOpenWorkspace`).
 */

export interface SharedWithYouProps {
  /** Signed in: only then is anything shared with this person. */
  enabled: boolean;
  scope: string;
  /** The machine in view; what it shares is already in the sidebar's own workspaces. */
  currentMachineId: string;
  onOpenChat: (entry: SharedMachine, projectId: string, agent: AgentInfo) => void;
  onOpenWorkspace: (entry: SharedMachine, projectId: string) => void;
}

export function SharedWithYou(props: SharedWithYouProps) {
  const shared = useSharedWithMe(props.enabled).data?.filter(
    (entry) => entry.machine.id !== props.currentMachineId,
  );
  if (!props.enabled || !shared?.length) return null;
  return (
    <SidebarSection title="Shared with you">
      <ul className="mt-1 space-y-0.5">
        {shared.map((entry) => (
          <SharedMachineRows key={entry.machine.id} entry={entry} {...props} />
        ))}
      </ul>
    </SidebarSection>
  );
}

function SharedMachineRows({
  entry,
  scope,
  onOpenChat,
  onOpenWorkspace,
}: SharedWithYouProps & { entry: SharedMachine }) {
  const connection = useSharedConnection(entry, scope);
  const agents = useConnectionAgents(connection.transport);
  const now = useMinuteClock();
  const phone = useContext(CompactLayoutContext);
  const owner = entry.owner.name || "Teammate";
  const offline = entry.machine.status !== "running" || !sharedHost(entry) || connection.failed;
  const workspaces = sharedWorkspaces(connection.workspace, agents, entry.grants);
  if (offline || !workspaces.length)
    return (
      <li
        data-shared-machine={entry.machine.id}
        className={cn(
          "flex h-8 items-center gap-2 rounded-md px-2 text-ui",
          phone && "mobile-project",
        )}
      >
        <OwnerInitial name={owner} />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{machineOf(owner)}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {offline ? "Offline" : connection.workspace ? "Nothing open" : "Connecting…"}
        </span>
      </li>
    );
  return (
    <>
      {workspaces.map(({ project, chats }) => (
        <li key={project.id} data-shared-workspace={project.id}>
          <div
            className={cn(
              "group flex items-center rounded-md hover:bg-sidebar-accent/70",
              phone && "mobile-project",
            )}
          >
            <button
              type="button"
              aria-label={`${project.name}, shared by ${owner}`}
              onClick={() => onOpenWorkspace(entry, project.id)}
              className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ProjectImage source={null} isGit={false} name={project.name} />
              <span className="min-w-0 flex-1 truncate py-1 text-left [text-box:trim-both_cap_alphabetic]">
                {project.name}
              </span>
              <SidebarTooltip content={`Shared by ${owner}, from ${machineOf(owner)}`}>
                <span className="flex shrink-0">
                  <OwnerInitial name={owner} />
                </span>
              </SidebarTooltip>
            </button>
          </div>
          {chats.length > 0 && (
            <ul aria-label={`${project.name} chats shared by ${owner}`} className="space-y-0.5">
              {chats.map((agent) => (
                <SharedChatRow
                  key={agent.id}
                  agent={agent}
                  now={now}
                  onOpen={() => onOpenChat(entry, project.id, agent)}
                />
              ))}
            </ul>
          )}
        </li>
      ))}
    </>
  );
}

function SharedChatRow({
  agent,
  now,
  onOpen,
}: {
  agent: AgentInfo;
  now: number;
  onOpen: () => void;
}) {
  const phone = useContext(CompactLayoutContext);
  const state = chatState(agent);
  return (
    <li
      data-shared-chat={agent.id}
      className={cn(
        "group/row flex items-center rounded-md hover:bg-sidebar-accent/70",
        phone && "mobile-sidebar-tab",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md pr-2 pl-2 text-left text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <RowDot state={state} status={chatAgentStatus(agent)} />
        <span className="min-w-0 flex-1 truncate">{agent.name}</span>
        {state === "working" ? (
          <RowWorking />
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {shortAge(agent.updatedAt, now)}
          </span>
        )}
      </button>
    </li>
  );
}

function OwnerInitial({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-foreground"
    >
      {initial(name)}
    </span>
  );
}

/**
 * The phone's "Shared with you": the phone reaches one machine at a time, so it lists each
 * teammate's machine, and opening one shows what was shared there, in the usual sidebar.
 */
export function SharedMachinesList({
  enabled,
  currentMachineId,
  onOpen,
}: {
  enabled: boolean;
  currentMachineId: string | null;
  onOpen: (machineId: string) => void;
}) {
  const shared = useSharedWithMe(enabled).data?.filter(
    (entry) => entry.machine.id !== currentMachineId,
  );
  if (!enabled || !shared?.length) return null;
  return (
    <SidebarSection title="Shared with you">
      <ul className="mt-1 space-y-0.5">
        {shared.map((entry) => {
          const owner = entry.owner.name || "Teammate";
          const offline = entry.machine.status !== "running" || !sharedHost(entry);
          return (
            <li
              key={entry.machine.id}
              data-shared-machine={entry.machine.id}
              className="mobile-project flex items-center rounded-md"
            >
              <button
                type="button"
                disabled={offline}
                onClick={() => onOpen(entry.machine.id)}
                aria-label={`${machineOf(owner)}${offline ? ", offline" : ""}`}
                className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-ui disabled:opacity-60"
              >
                <OwnerInitial name={owner} />
                <span className="min-w-0 flex-1 truncate">{machineOf(owner)}</span>
                {offline && <span className="shrink-0 text-xs text-muted-foreground">Offline</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </SidebarSection>
  );
}

/** On the phone, a pane that shows a teammate's chat opens it on their machine instead. */
export function RemotePaneOnPhone({ remote, onOpen }: { remote: RemoteChat; onOpen: () => void }) {
  const machine = machineOf(remote.owner);
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <h3 className="text-ui font-medium text-foreground">{remote.title}</h3>
      <p className="max-w-sm text-ui text-muted-foreground">This chat is on {machine}.</p>
      <Button variant="outline" onClick={onOpen}>
        Open on {machine}
      </Button>
    </div>
  );
}
