import { useFleet, type Fleet } from "@/machines/fleet-context";
import { LOCAL_HOST } from "@/workspace/machines";
import { PERSONAL_BOTS_CAPABILITY, WORKSPACE_BOTS_CAPABILITY } from "@concors/protocol";
import { useTeam } from "./state";
import { useEffect, useState } from "react";
import type { PersonalBotProfile, ProviderStatus, WorkspaceSnapshot } from "@concors/protocol";
import { defaultProvider } from "@/agents/default-provider";
import { useAgentBots, workspaceBots } from "./agent-bots";

export interface BotMachine {
  workspace: WorkspaceSnapshot | null;
  canEdit: boolean;
}

/** What to do when the machine has no agent. Concors Cloud is named only where New bot offers it:
 * signed out, or in setup's machine step, it is not there to pick. Settings has no Providers page
 * to send anyone to. */
export function noAgentHint(cloud: boolean): string {
  return cloud
    ? "Install Codex, Claude Code or OpenCode on this machine, or use Concors Cloud."
    : "Install Codex, Claude Code or OpenCode on this machine to use your own agent.";
}

/** A machine by the name the Machines list gives it, connected or not. */
export function machineName(
  fleet: { sources: Pick<Fleet["sources"][number], "host">[] } & Pick<Fleet, "unavailable">,
  id: string | undefined,
): string | undefined {
  return (
    fleet.sources.find((s) => s.host.machineId === id)?.host.label ??
    fleet.unavailable.find((m) => m.id === id)?.label
  );
}

/** A live provider list can change while the dialog is open. Never switch billing modes
 * or silently substitute a different agent after the person chooses one. */
export function useBotRuntime(personal: BotMachine | undefined, cloud = false) {
  const fleet = useFleet();
  const workspaceId = useTeam().activeTeam?.id;
  const [machine, pick] = useState(fleet?.focused);
  const local = useAgentBots();
  const source = fleet?.sources.find((s) => s.host.machineId === machine);
  const connection = fleet ? source?.connection.transport : local.connection;
  const endpoint = connection?.endpoint;
  const found = fleet
    ? machineName(fleet, machine)
    : endpoint && endpoint.kind !== "local"
      ? endpoint.label
      : LOCAL_HOST.label;
  // A machine removed while the dialog is open keeps the name it had.
  const [name, setName] = useState(found);
  if (found && found !== name) setName(found);
  const available =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(PERSONAL_BOTS_CAPABILITY) &&
    (!workspaceId || !!connection.state.daemon.capabilities.includes(WORKSPACE_BOTS_CAPABILITY));
  const bots = fleet ? workspaceBots(source?.agents ?? [], workspaceId) : local.bots;
  const workspace = fleet ? source?.connection.workspace : personal?.workspace;
  const editable = fleet ? source?.canEdit : personal?.canEdit;
  const [provider, setProvider] = useState("");
  const [providers, setCatalog] = useState<{
    connection: typeof connection;
    list: ProviderStatus[];
  }>();
  const catalog = providers?.connection === connection ? providers?.list : null;
  const [failure, setFailure] = useState("");
  const epoch = workspace?.epoch;
  const connected =
    !!personal && available && !!editable && !!workspace && connection?.workspace?.epoch === epoch;
  useEffect(() => {
    if (!connected || !connection) return;
    let current = true;
    void connection
      .requestProvider({ kind: "list" }, crypto.randomUUID())
      .then(({ outcome }) => {
        if (!current) return;
        if (outcome.status === "error") throw new Error(outcome.message);
        const list = outcome.providers.filter((p) => p.enabled && p.installed && !p.subscription);
        setCatalog({ connection, list: outcome.providers });
        setFailure("");
        setProvider(
          (previous) =>
            previous ||
            defaultProvider(
              list.map((p) => p.id),
              connection.agents,
            ) ||
            "",
        );
      })
      .catch(() => {
        if (current) setFailure("Couldn’t load agents. Reconnect the machine and try again.");
      });
    return () => {
      current = false;
    };
  }, [connected, connection, epoch]);
  const installed = catalog?.filter((p) => p.enabled && p.installed && !p.subscription) ?? [];
  const selected = installed.find((p) => p.id === provider);
  const status = !connected
    ? connection?.state.status === "ready" && !available
      ? "Update the machine daemon to use your own agent."
      : "Connect a machine to use your own agent."
    : failure || (!catalog ? "Loading agents…" : !installed.length ? noAgentHint(cloud) : "");
  const start = async (profile: PersonalBotProfile) => {
    if (!connected || !selected || !connection || !epoch || connection.workspace?.epoch !== epoch)
      throw new Error("Connect a machine and choose an available agent.");
    const { outcome } = await connection.requestAgent(
      {
        kind: "create-personal-bot",
        ...(workspaceId ? { workspaceId } : {}),
        epoch,
        profile,
        provider: selected.id,
      },
      crypto.randomUUID(),
    );
    if (outcome.status === "error") throw new Error(outcome.message);
    const bot = outcome.conversation.agent.personalBot;
    if (!bot) throw new Error("Update the machine daemon to use personal bots.");
    const sessionId = outcome.conversation.agent.id;
    return {
      id: bot.id,
      /** The bot's first message, on the machine that made it. */
      send: async (text: string) => {
        // The daemon answers "created" before the bot's agent has started, and takes no message
        // until it has: wait for it to be idle rather than report a bot that could not be made.
        const started = Date.now();
        for (;;) {
          const status = connection.agents.find((agent) => agent.id === sessionId)?.status;
          if (status !== "starting" || Date.now() - started > 30_000) break;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        const sent = await connection.requestAgent(
          { kind: "send", sessionId, text },
          crypto.randomUUID(),
        );
        if (sent.outcome.status === "error") throw new Error(sent.outcome.message);
      },
    };
  };
  const create = async (profile: PersonalBotProfile) => (await start(profile)).id;
  return {
    source,
    machine,
    name: found ?? name ?? LOCAL_HOST.label,
    machines: fleet?.sources,
    pick: (id: string) => {
      const origin = fleet?.sources.find((m) => m.host.machineId === id);
      if (origin?.indexed) fleet?.visit(origin.host, { kind: "teams", then: () => pick(id) });
      else pick(id);
      setCatalog(undefined);
      setFailure("");
      setProvider("");
    },
    provider,
    selectProvider: setProvider,
    selected,
    installed,
    catalog,
    status,
    connected,
    ready: !status && !!selected,
    create,
    start,
    bots,
  };
}
