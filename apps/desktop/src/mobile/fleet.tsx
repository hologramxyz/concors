import { useContext, type ReactNode } from "react";
import type { MobileState } from "@concors/client-core";
import type { WorkspaceSnapshot, WorkspaceOperation } from "@concors/protocol";
import { useAgents } from "@/agents/context";
import { MachineScope } from "@/machines/fleet";
import { FleetContext, useFleet, type Source, type Fleet } from "@/machines/fleet-context";
import { useTeam } from "@/team/state";
import { SharingProvider } from "@/team/sharing-provider";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { workspaceEntries } from "@/search/index";
import { Folder, MessageSquare, Terminal } from "lucide-react";
import { NewWorkspaceMenu } from "@/workspace/new-workspace-menu";
import { MachineIcon } from "@/machines/machine-icon";
import { channelKey, readChannels } from "@/personal/channels";

export function MobileFleet({
  host,
  workspace,
  canEdit,
  execute,
  visit,
  report,
  children,
}: {
  host: MobileState;
  workspace: WorkspaceSnapshot | null;
  canEdit: boolean;
  execute: (operation: WorkspaceOperation) => Promise<void>;
  children: ReactNode;
} & Pick<Fleet, "visit" | "report">) {
  const agents = useAgents();
  const { personal } = useTeam();
  const transport = useContext(TerminalConnectionContext);
  const focused = host.machineId ?? "";
  const sources = host.machines.flatMap<Source>((machine) => {
    const current = machine.id === focused;
    const index = host.inventory?.find((i) => i.machineId === machine.id);
    if (!current && !index) return [];
    const daemon = current ? transport : null;
    const snapshot = current ? workspace : (index?.workspace ?? null);
    return [
      {
        host: {
          machineId: machine.id,
          label: machine.name,
          connections: [],
          preferredConnectionId: null,
        },
        icon: machine.icon,
        indexed: !current,
        index: current ? undefined : index,
        previewCount: current ? 0 : (index?.previews?.length ?? 0),
        agents: current ? agents : (index?.agents ?? []),
        channels: current
          ? personal.channels
          : snapshot
            ? readChannels(channelKey(host.me?.user.id ?? null, snapshot.machineId))
            : [],
        canEdit: current && canEdit,
        connection: {
          workspace: snapshot,
          transport: daemon,
          state: daemon?.state ?? { status: "disconnected" },
          link: "connected",
          failed: false,
          execute: current
            ? execute
            : async () => {
                throw new Error("Open the project to edit it.");
              },
        },
      },
    ];
  });
  return (
    <FleetContext
      value={
        host.direct || sources.length === 0
          ? null
          : { focused, sources, visit, report, unavailable: [] }
      }
    >
      {/* Sharing on the phone is the desktop's: the same control, recipients and access. */}
      <SharingProvider>{children}</SharingProvider>
    </FleetContext>
  );
}

// Open the owning relay before running any command. Background metadata alone
// must never send a request through the current project's authenticated socket.
export function IndexedProjects() {
  const fleet = useFleet();
  if (!fleet || fleet.sources.length < 2) return null;
  return (
    <>
      {fleet.sources
        .filter((s) => s.indexed)
        .map((source) => {
          const { host, connection } = source;
          return (
            <MachineScope source={source} key={host.machineId}>
              <section aria-label={host.label}>
                <div className="flex items-center gap-ds-2 px-ds-2 text-xs text-fg-secondary">
                  <MachineIcon icon={source.icon} className="size-ds-icon-xs" />
                  <span className="min-w-0 flex-1 truncate">{host.label}</span>
                  <NewWorkspaceMenu
                    disabled={false}
                    onNew={() => fleet.visit(host, { kind: "new" })}
                    onOpen={(kind) => fleet.visit(host, { kind })}
                  />
                </div>
                {workspaceEntries(connection.workspace?.projects ?? [], source.agents).map(
                  (entry) => {
                    const Icon =
                      entry.kind === "workspace" ? Folder : entry.agent ? MessageSquare : Terminal;
                    return (
                      <button
                        type="button"
                        key={entry.id}
                        className={`flex h-(--ds-size-touch) w-full items-center gap-ds-2 rounded-(--ds-sidebar-row-radius) text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus ${entry.kind === "workspace" ? "px-ds-2" : "pr-ds-2 pl-ds-6 text-fg-secondary"}`}
                        onClick={() =>
                          fleet.visit(
                            host,
                            entry.target
                              ? { kind: "pane", pane: entry.target }
                              : entry.agent
                                ? { kind: "agent", id: entry.agent.id }
                                : { kind: "project", id: entry.projectId },
                          )
                        }
                      >
                        <Icon className="size-ds-icon-sm shrink-0" />
                        <span className="truncate">{entry.title}</span>
                      </button>
                    );
                  },
                )}
              </section>
            </MachineScope>
          );
        })}
    </>
  );
}
