import { useEffect, useState } from "react";
import type { PersonalBotProfile, ProviderStatus, WorkspaceSnapshot } from "@concors/protocol";
import { defaultProvider } from "@/agents/default-provider";
import { useAgentBots } from "./agent-bots";

export interface BotMachine {
  workspace: WorkspaceSnapshot | null;
  canEdit: boolean;
}

/** A live provider list can change while the dialog is open. Never switch billing modes
 * or silently substitute a different agent after the person chooses one. */
export function useBotRuntime(personal: BotMachine | undefined, managed: boolean) {
  const { connection, available, bots } = useAgentBots();
  const workspace = personal?.workspace;
  const [own, setOwn] = useState(
    !!personal && (!managed || (available && personal.canEdit && !!workspace)),
  );
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [catalog, setCatalog] = useState<ProviderStatus[] | null>(null);
  const [failure, setFailure] = useState("");
  const epoch = workspace?.epoch;
  const connected =
    available && !!personal?.canEdit && !!workspace && connection?.workspace?.epoch === epoch;
  useEffect(() => {
    if (!connected || !connection) return;
    let current = true;
    void connection
      .requestProvider({ kind: "list" }, crypto.randomUUID())
      .then(({ outcome }) => {
        if (!current) return;
        if (outcome.status === "error") throw new Error(outcome.message);
        const list = outcome.providers.filter((p) => p.enabled && p.installed && !p.subscription);
        setCatalog(outcome.providers);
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
    : failure ||
      (!catalog
        ? "Loading agents…"
        : !installed.length
          ? "Install an agent in Settings → Providers, or use Concors Managed."
          : "");
  const create = async (profile: PersonalBotProfile) => {
    if (!connected || !selected || !connection || !epoch || connection.workspace?.epoch !== epoch)
      throw new Error("Connect a machine and choose an available agent.");
    const { outcome } = await connection.requestAgent(
      {
        kind: "create-personal-bot",
        epoch,
        profile,
        provider: selected.id,
        ...(model ? { model } : {}),
      },
      crypto.randomUUID(),
    );
    if (outcome.status === "error") throw new Error(outcome.message);
    const bot = outcome.conversation.agent.personalBot;
    if (!bot) throw new Error("Update the machine daemon to use personal bots.");
    return bot.id;
  };
  return {
    own,
    setOwn,
    managed,
    provider,
    model,
    setModel,
    selectProvider: (next: string) => {
      setProvider(next);
      setModel("");
    },
    selected,
    installed,
    catalog,
    status,
    ready: !status && !!selected,
    create,
    bots,
  };
}
