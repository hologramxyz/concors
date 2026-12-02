import { createContext, useContext, useMemo, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { sessionRole, type LayoutNode, type RemoteChat, type ShareRole } from "@concors/protocol";
import type { Machine } from "@concors/api-client";
import { machineHost } from "@concors/client-core";
import { resolveHostEndpoint } from "@/daemon/resolve-endpoint";
import { useDaemonConnection, type DaemonConnectionHandle } from "@/daemon/use-daemon-connection";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { AgentsProvider } from "@/agents/state";
import { useAgents } from "@/agents/context";
import { AgentPaneIcon } from "@/agents/activity";
import { Chat } from "@/agents/chat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { initial, useTeamAccess } from "./access";
import { machineOf, sharedHost } from "./shared";
import { RemoteChatsContext, useSharedConnection, useSharedWithMe } from "./remote-connection";

/*
 * A teammate's chat in a pane of this desk. The pane only points at it (`remote` on the pane); this
 * opens its own connection to the teammate's machine, the way the app reaches any machine, with
 * this person's machine token, so that machine decides what they see and may do. Watch, Steer and
 * Admin then behave in the pane exactly as on that machine. When the machine is off, or the chat
 * is no longer shared, the pane says so in place of the chat.
 */

type RemoteState =
  | { kind: "connecting" }
  | { kind: "offline" }
  | { kind: "revoked" }
  | { kind: "ready"; connection: DaemonConnectionHandle };

interface RemoteChatValue {
  readonly remote: RemoteChat;
  readonly state: RemoteState;
  readonly retry: () => void;
  /** What to call the machine: "Dashk's machine" for a teammate's, its own name for yours. */
  readonly machine: string;
}
const RemoteChatContext = createContext<RemoteChatValue | null>(null);

const ROLE_LABELS: Record<ShareRole, string> = { watch: "Watch", steer: "Steer", admin: "Admin" };

/**
 * Wraps a pane that shows a teammate's chat: everything inside reads that machine's connection,
 * chats and access, so the chat, its status icon and its composer are the ones it has there.
 */
export function RemoteChatScope({ remote, children }: { remote: RemoteChat; children: ReactNode }) {
  const available = useContext(RemoteChatsContext);
  const shared = useSharedWithMe(!!available);
  const entry = shared.data?.find((item) => item.machine.id === remote.machineId);
  const connection = useSharedConnection(entry, available?.scope ?? "");
  const state: RemoteState = !available
    ? { kind: "offline" }
    : shared.data === undefined
      ? shared.error
        ? { kind: "offline" }
        : { kind: "connecting" }
      : !entry || connection.error === "Access revoked"
        ? { kind: "revoked" }
        : entry.machine.status !== "running" || !sharedHost(entry) || connection.failed
          ? { kind: "offline" }
          : connection.transport && connection.workspace
            ? { kind: "ready", connection }
            : { kind: "connecting" };
  return (
    <RemoteChatProvider
      remote={remote}
      state={state}
      connection={connection}
      retry={() => {
        void shared.refresh();
        connection.reconnectNow();
      }}
    >
      {children}
    </RemoteChatProvider>
  );
}

/**
 * The same, for a chat on another of this person's own machines: a second connection to it, as
 * the machine switcher would make, kept beside the one in view instead of replacing it.
 */
export function OwnMachineChatScope({
  remote,
  machine,
  children,
}: {
  remote: RemoteChat;
  machine: Pick<Machine, "id" | "name" | "hostname" | "status">;
  children: ReactNode;
}) {
  const available = useContext(RemoteChatsContext);
  const hostname = machine.hostname;
  const endpoint = useMemo(() => {
    if (!hostname) return null;
    try {
      return resolveHostEndpoint(
        machineHost({ id: machine.id, name: machine.name, hostname }),
        null,
      );
    } catch {
      return null;
    }
    // The address is what matters; the name only labels the endpoint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machine.id, hostname]);
  const running = machine.status === "running";
  const connection = useDaemonConnection(
    available && running ? endpoint : null,
    machine.id,
    available?.scope ?? "",
  );
  const state: RemoteState =
    !available || !running || !endpoint || connection.failed
      ? { kind: "offline" }
      : connection.error === "Access revoked"
        ? { kind: "revoked" }
        : connection.transport && connection.workspace
          ? { kind: "ready", connection }
          : { kind: "connecting" };
  return (
    <RemoteChatProvider
      remote={remote}
      machine={machine.name}
      state={state}
      connection={connection}
      retry={connection.reconnectNow}
    >
      {children}
    </RemoteChatProvider>
  );
}

function RemoteChatProvider({
  remote,
  machine = machineOf(remote.owner),
  state,
  connection,
  retry,
  children,
}: {
  remote: RemoteChat;
  machine?: string;
  state: RemoteState;
  connection: DaemonConnectionHandle;
  retry: () => void;
  children: ReactNode;
}) {
  const value = useMemo<RemoteChatValue>(
    () => ({ remote, state, retry, machine }),
    // A new state object each render; what it says is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      remote,
      machine,
      state.kind,
      connection.transport,
      connection.state,
      connection.link,
      connection.workspace,
    ],
  );
  return (
    <RemoteChatContext value={value}>
      <TerminalConnectionContext value={state.kind === "ready" ? connection.transport : null}>
        <AgentsProvider connection={state.kind === "ready" ? connection.transport : null}>
          {children}
        </AgentsProvider>
      </TerminalConnectionContext>
    </RemoteChatContext>
  );
}

/** The name the chat's machine gives its workspace, or the fallback until it is connected. */
export function RemoteWorkspaceName({
  projectId,
  fallback,
}: {
  projectId: string;
  fallback?: string | undefined;
}) {
  const value = useContext(RemoteChatContext);
  const workspace = value?.state.kind === "ready" ? value.state.connection.workspace : null;
  const name =
    workspace?.projects.find((project) => project.id === projectId)?.name ??
    workspace?.closedProjects?.find((project) => project.id === projectId)?.name;
  return <>{name ?? fallback ?? null}</>;
}

/** In the pane's header, where a chat's icon and title go: the chat, whose machine, your role. */
export function RemotePaneTitle({
  node,
}: {
  node: Extract<LayoutNode, { kind: "pane" }> & { remote: RemoteChat };
}) {
  const remote = node.remote;
  const agent = useAgents().find((item) => item.id === remote.sessionId);
  const access = useTeamAccess();
  const role =
    access && !access.owner ? sessionRole(access.grants, remote.projectId, remote.sessionId) : null;
  const title = node.name ?? agent?.name ?? remote.title;
  const machine = machineOf(remote.owner);
  return (
    <>
      <AgentPaneIcon sessionId={agent ? agent.id : null} />
      <span className="min-w-0 shrink truncate text-ui" title={title}>
        {title}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5 pl-1">
        <SidebarTooltip place="title-bar" content={`This chat runs on ${machine}`}>
          <span
            data-remote-machine=""
            className="flex min-w-0 items-center gap-1 truncate text-xs text-muted-foreground"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-foreground"
            >
              {initial(remote.owner)}
            </span>
            {/* A narrow pane keeps the owner's initial and the role; the tooltip names the machine. */}
            <span className="truncate @max-xs:sr-only">{machine}</span>
          </span>
        </SidebarTooltip>
        {role && (
          <Badge variant="secondary" aria-label={`Your role: ${ROLE_LABELS[role]}`}>
            {ROLE_LABELS[role]}
          </Badge>
        )}
      </span>
    </>
  );
}

/** The pane's body: the chat itself, or what stands in for it while it cannot be shown. */
export function RemoteChatBody() {
  const value = useContext(RemoteChatContext);
  const agents = useAgents();
  if (!value) return null;
  const { remote, state, retry, machine } = value;
  if (state.kind === "ready") {
    const agent = agents.find((item) => item.id === remote.sessionId);
    if (agent)
      return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {state.connection.link === "reconnecting" && (
            <div
              role="status"
              className="flex shrink-0 items-center gap-2 border-b bg-muted px-4 py-1 text-xs text-muted-foreground"
            >
              <span
                aria-hidden="true"
                className="size-[5px] shrink-0 animate-pulse rounded-full bg-warning"
              />
              <span className="min-w-0 flex-1 truncate">Reconnecting to {machine}…</span>
            </div>
          )}
          <Chat
            key={agent.id}
            sessionId={agent.id}
            canEdit={state.connection.state.status === "ready" && state.connection.workspaceReady}
          />
        </div>
      );
    // The machine answered without it: no longer shared with this person, or deleted.
    if (state.connection.workspaceReady)
      return (
        <RemoteNotice title={`${remote.title} is no longer shared with you`}>
          Ask {remote.owner} to share it again to see it here.
        </RemoteNotice>
      );
  }
  if (state.kind === "revoked")
    return (
      <RemoteNotice title={`${remote.owner} stopped sharing this chat`}>
        You can close this pane. It comes back here if {remote.owner} shares it again.
      </RemoteNotice>
    );
  if (state.kind === "offline")
    return (
      <RemoteNotice
        title={`${machine} is offline`}
        action={
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        }
      >
        {remote.title} shows here again when it is back on.
      </RemoteNotice>
    );
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 items-center justify-center gap-2 p-6 text-ui text-muted-foreground"
    >
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      Connecting to {machine}…
    </div>
  );
}

export function RemoteNotice({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
    >
      <h3 className="text-ui font-medium text-foreground">{title}</h3>
      <p className="max-w-sm text-ui text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}
