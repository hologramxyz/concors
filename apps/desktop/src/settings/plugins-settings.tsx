import { EmptyState } from "@/components/empty-state";
import { useContext, useEffect, useState } from "react";
import {
  MACHINE_PLUGINS_CAPABILITY,
  MACHINE_PLUGINS_LIST_CAPABILITY,
  type AgentPlugin,
  type ProviderPluginList,
  type ProviderStatus,
} from "@concors/protocol";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Section, SettingsCard } from "@/views/settings-primitives";
import { Puzzle } from "lucide-react";

/** Where each CLI installs plugins, since Concors leaves installing them to the CLI. */
const INSTALL_HINTS: Record<string, string> = {
  claude: "Install one in a terminal on this machine with /plugin in Claude Code.",
  codex: "Install one in a terminal on this machine with /plugins in Codex.",
};

/**
 * The plugins Claude Code and Codex have installed on the connected machine, each with a switch.
 * The CLIs own their plugins, so installing one, and signing in to the service it connects to,
 * still happen in the CLI; this page shows what every chat gets and turns plugins on or off.
 */
export function PluginsSettings() {
  const connection = useContext(TerminalConnectionContext);
  const [state, setState] = useState(connection?.state);
  const [data, setData] = useState<{
    requestId: string;
    providers: ProviderStatus[];
    pluginLists: ProviderPluginList[] | undefined;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => connection?.subscribe(setState), [connection]);
  const supported =
    state?.status === "ready" && !!state.daemon.capabilities?.includes(MACHINE_PLUGINS_CAPABILITY);
  const canBatch =
    state?.status === "ready" &&
    !!state.daemon.capabilities?.includes(MACHINE_PLUGINS_LIST_CAPABILITY);
  useEffect(() => {
    if (!supported || !connection) return;
    let cancelled = false;
    connection
      .requestProvider({ kind: canBatch ? "plugins-list" : "list" }, crypto.randomUUID())
      .then(
        ({ requestId, outcome }) => {
          if (cancelled) return;
          if (outcome.status === "error") {
            setData(null);
            setError(outcome.message);
          } else {
            setError(null);
            setData({
              requestId,
              // The machine's own Claude Code and Codex; a subscription shares their plugins' setup.
              providers: outcome.providers.filter(
                (p) => (p.id === "claude" || p.id === "codex") && p.installed && p.enabled,
              ),
              pluginLists: outcome.pluginLists,
            });
          }
        },
        (cause: unknown) => {
          if (!cancelled) {
            setData(null);
            setError(cause instanceof Error ? cause.message : "Could not load providers.");
          }
        },
      );
    return () => {
      cancelled = true;
    };
  }, [supported, canBatch, connection]);
  return (
    <Section
      title="Plugins"
      description="Skills, commands and tools for every chat on this machine."
    >
      {!supported ? (
        <EmptyState
          icon={Puzzle}
          title={state?.status === "ready" ? "Update your machine" : "Connect a machine"}
        >
          {state?.status === "ready"
            ? "Update this machine’s Concors service to see its plugins here."
            : "Connect to a machine to see its plugins."}
        </EmptyState>
      ) : !data ? (
        !error && (
          <p role="status" className="text-sm text-muted-foreground">
            Loading plugins…
          </p>
        )
      ) : data.providers.length === 0 ? (
        <EmptyState icon={Puzzle} title="No agent providers installed">
          Neither Claude Code nor Codex is installed on this machine.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {data.providers.map((provider) => (
            <ProviderPlugins
              key={`${data.requestId}:${provider.id}`}
              provider={provider}
              initial={data.pluginLists?.find((list) => list.id === provider.id)?.outcome}
            />
          ))}
          <p className="text-sm text-muted-foreground">
            Changes apply to new chats. Open chats keep the plugins they started with.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </Section>
  );
}

function ProviderPlugins({
  provider,
  initial,
}: {
  provider: ProviderStatus;
  initial: ProviderPluginList["outcome"] | undefined;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [plugins, setPlugins] = useState<AgentPlugin[] | null>(
    initial?.status === "ok" ? initial.plugins : null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    initial?.status === "error" ? initial.message : null,
  );
  useEffect(() => {
    if (!connection || initial) return;
    let cancelled = false;
    connection.requestProvider({ kind: "plugins", id: provider.id }, crypto.randomUUID()).then(
      (result) => {
        if (cancelled) return;
        if (result.outcome.status === "error") setError(result.outcome.message);
        else setPlugins(result.outcome.plugins ?? []);
      },
      (cause: unknown) => {
        if (!cancelled)
          setError(cause instanceof Error ? cause.message : "Could not load plugins.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [connection, provider.id, initial]);
  const toggle = (plugin: AgentPlugin, enabled: boolean) => {
    if (!connection || busy) return;
    setBusy(plugin.id);
    setError(null);
    connection
      .requestProvider(
        { kind: "plugin-enable", id: provider.id, plugin: plugin.id, enabled },
        crypto.randomUUID(),
      )
      .then((result) => {
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
        setPlugins(result.outcome.plugins ?? []);
      })
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Could not change the plugin."),
      )
      .finally(() => setBusy(null));
  };
  return (
    <section aria-label={`${provider.label} plugins`} className="space-y-2">
      <h3 className="text-sm font-medium">{provider.label}</h3>
      <SettingsCard className="divide-y">
        {!plugins && !error && (
          <p role="status" className="p-4 text-sm text-muted-foreground">
            Loading plugins…
          </p>
        )}
        {plugins?.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">
            No plugins yet. {INSTALL_HINTS[provider.id]}
          </p>
        )}
        {plugins?.map((plugin) => (
          <label
            key={plugin.id}
            data-plugin={plugin.id}
            className="flex items-start gap-3 p-4 has-[:disabled]:cursor-default"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{plugin.name}</span>
              <span className="mt-0.5 flex gap-2 text-xs text-muted-foreground">
                <span className="min-w-0 truncate">{plugin.marketplace}</span>
                {plugin.version && <span className="shrink-0">v{plugin.version}</span>}
              </span>
              {plugin.description && (
                <span className="mt-1 block text-xs text-muted-foreground">
                  {plugin.description}
                </span>
              )}
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label={plugin.name}
              checked={plugin.enabled}
              disabled={!plugin.canToggle || busy !== null}
              onChange={(event) => toggle(plugin, event.target.checked)}
              className="mobile-setting-toggle mt-1 size-4 shrink-0 accent-primary"
            />
          </label>
        ))}
      </SettingsCard>
      {plugins?.some((plugin) => !plugin.canToggle) && (
        <p className="text-xs text-muted-foreground">
          Plugins that can’t be switched here are managed by a project or your organization.
        </p>
      )}
      {plugins && plugins.length > 0 && (
        <p className="text-xs text-muted-foreground">{INSTALL_HINTS[provider.id]}</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
