import { useContext, type ReactNode } from "react";
import type { SharedMachine } from "@concors/api-client";
import { sessionRole, type AgentInfo, type ShareRole } from "@concors/protocol";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { useAgents } from "@/agents/context";
import { chatAgentStatus } from "@/agents/agent-status";
import { RowDot, RowWorking } from "@/workspace/sidebar-tabs";
import { chatState, useMinuteClock } from "@/workspace/sidebar-rows";
import { shortAge } from "@/lib/format-date";
import { chatRole, initial, useTeamAccess } from "./access";
import { memberChats } from "./member-chats";
import { MemberOpenersContext } from "./member-openers";
import { RemoteChatsContext, useConnectionAgents, useSharedConnection } from "./remote-connection";
import { machineOf } from "./shared";

/*
 * A teammate's panel, from their avatar in a shared workspace's header or a group direct message
 * (docs/sharing.md, "Member panel"): who they are here, and their running and recent chats that
 * this person may see, each opening as this person's role allows (the chat shows a composer or
 * the Watch note). The lists are only what the machines sent, which their grants decide.
 */

const ROLE_LABELS: Record<ShareRole, string> = { watch: "Watch", steer: "Steer", admin: "Admin" };

export function MemberMenu({
  person,
  role,
  here,
  shared,
  tooltip,
  children,
}: {
  person: { id: string; name: string; owner?: boolean };
  /** What they may do here, in words ("Steer on Concors site"), when known. */
  role: string | null;
  here: boolean;
  /** Their own machine, when it is shared with this person: its chats are listed too. */
  shared?: SharedMachine | undefined;
  /** The avatar's tooltip. */
  tooltip: string;
  /** The avatar that opens the panel. */
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <SidebarTooltip place="title-bar" content={tooltip}>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      </SidebarTooltip>
      <DropdownMenuContent
        align="end"
        aria-label={`${person.name}'s chats`}
        className="w-80 max-w-[calc(100vw-24px)] p-1"
      >
        <div className="flex items-center gap-2.5 px-2 py-2">
          <span className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">
            {initial(person.name)}
            {here && (
              <span
                aria-hidden="true"
                className="absolute -right-px -bottom-px size-2 rounded-full bg-emerald-500 ring-2 ring-popover"
              />
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">
              {person.name}
              {here && <span className="font-normal text-muted-foreground">, here now</span>}
            </span>
            {role && <span className="truncate text-xs text-muted-foreground">{role}</span>}
          </span>
        </div>
        <LocalChats person={person} />
        {shared?.owner.userId && <SharedChats ownerId={shared.owner.userId} entry={shared} />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LocalChats({ person }: { person: { id: string; owner?: boolean } }) {
  const agents = useAgents();
  const access = useTeamAccess();
  const openers = useContext(MemberOpenersContext);
  const chats = memberChats(agents, person);
  return (
    <ChatLists
      chats={chats}
      roleOf={(agent) => chatRole(access, agent)}
      onOpen={(agent) => openers?.openLocal(agent.id)}
      empty={!chats.running.length && !chats.recent.length}
    />
  );
}

/** Their chats on their own machine, through the connection Shared with you already keeps. */
function SharedChats({ ownerId, entry }: { ownerId: string; entry: SharedMachine }) {
  const available = useContext(RemoteChatsContext);
  const connection = useSharedConnection(entry, available?.scope ?? "");
  const agents = useConnectionAgents(connection.transport);
  const openers = useContext(MemberOpenersContext);
  // On their own machine, they are its owner.
  const chats = memberChats(agents, { id: ownerId, owner: true });
  if (!chats.running.length && !chats.recent.length) return null;
  return (
    <>
      <DropdownMenuSeparator />
      <p className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
        On {machineOf(entry.owner.name || "Teammate")}
      </p>
      <ChatLists
        chats={chats}
        roleOf={(agent) => sessionRole(entry.grants, agent.projectId, agent.id)}
        onOpen={(agent) => openers?.openShared(entry, agent.projectId, agent)}
        empty={false}
      />
    </>
  );
}

function ChatLists({
  chats,
  roleOf,
  onOpen,
  empty,
}: {
  chats: ReturnType<typeof memberChats>;
  roleOf: (agent: AgentInfo) => ShareRole | null;
  onOpen: (agent: AgentInfo) => void;
  empty: boolean;
}) {
  const now = useMinuteClock();
  if (empty)
    return (
      <p className="px-2 pb-2 text-xs text-muted-foreground">
        None of their chats here are shared with you.
      </p>
    );
  const group = (label: string, list: AgentInfo[]) =>
    list.length > 0 && (
      <div role="group" aria-label={label}>
        <p className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">{label}</p>
        {list.map((agent) => {
          const state = chatState(agent);
          const role = roleOf(agent);
          const files = agent.changes?.files ?? 0;
          return (
            <DropdownMenuItem
              key={agent.id}
              data-member-chat={agent.id}
              onSelect={() => onOpen(agent)}
              className="flex min-w-0 items-center gap-2 px-2 py-1.5"
            >
              <RowDot state={state} status={chatAgentStatus(agent)} />
              <span className="min-w-0 flex-1 truncate">{agent.name}</span>
              {files > 0 && (
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {files === 1 ? "1 file" : `${files} files`}
                </span>
              )}
              {role === "watch" && (
                <span className="shrink-0 text-xs text-muted-foreground">{ROLE_LABELS[role]}</span>
              )}
              {state === "working" ? (
                <RowWorking />
              ) : (
                <span className="w-7 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                  {shortAge(agent.updatedAt, now)}
                </span>
              )}
            </DropdownMenuItem>
          );
        })}
      </div>
    );
  return (
    <>
      {group("Running", chats.running)}
      {group("Recent", chats.recent)}
    </>
  );
}
