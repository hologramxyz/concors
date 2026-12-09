import { useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import type { AgentProviderCatalog } from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "./context";
import { modelCatalog, type ModelCatalog } from "./model-catalog";

type AgentModel = AgentProviderCatalog["models"][number];

const empty: ReturnType<ModelCatalog["getSnapshot"]> = { providers: [], pending: [], error: null };
const emptySnapshot = () => empty;
const emptySubscribe = () => () => undefined;

/**
 * The models a provider offers on this machine, as a chat's model picker lists them, for forms
 * that start chats later (webhooks, schedules) and so have no chat of their own to ask. The machine
 * is asked through one of its chats, a workspace's own when it has one; until it answers, the
 * models that provider's chats already report stand in.
 */
export function useProviderModels(
  provider: string,
  projectId: string | null,
): { models: readonly AgentModel[]; loading: boolean } {
  const connection = useContext(TerminalConnectionContext);
  const agents = useAgents();
  const anchor =
    agents.find((a) => !a.supervisor && a.threadId && a.projectId === projectId) ??
    agents.find((a) => !a.supervisor && a.threadId);
  const epoch = connection?.workspace?.epoch;
  const directory = anchor?.directory;
  const catalog = useMemo(
    () =>
      connection && directory !== undefined ? modelCatalog(connection, directory, epoch) : null,
    [connection, directory, epoch],
  );
  const snapshot = useSyncExternalStore(
    catalog?.subscribe ?? emptySubscribe,
    catalog?.getSnapshot ?? emptySnapshot,
  );
  useEffect(() => {
    if (catalog && anchor && provider) void catalog.load(anchor, provider);
    // The anchor only says where to ask from; another one asks the same machine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, provider]);
  const listed = snapshot.providers.find((p) => p.id === provider)?.models ?? [];
  const reported = agents.find((a) => a.provider === provider && a.models?.length)?.models ?? [];
  return {
    models: listed.length ? listed : reported,
    loading: !!provider && snapshot.pending.includes(provider),
  };
}
