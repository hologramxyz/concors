import { ProviderRegistry } from "./registry.ts";
import { AcpProvider } from "./acp.ts";
import type { AgentProviderId, McpServer, ProviderConfig } from "@concors/protocol";
import { CodexAppServer } from "../codex/app-server.ts";
import { ClaudeProvider } from "./claude.ts";
import { OpenCodeProvider } from "./opencode.ts";
import { PiProvider } from "./pi.ts";
import type { ConversationProvider, InputHandler } from "./contract.ts";
export interface AgentToolContext {
  mcp?: McpServer;
  env?: NodeJS.ProcessEnv;
  instructions?: string;
  /** Calls to `mcp` need no approval: see preapprovedTool. */
  preapproved?: boolean;
  /**
   * More of Concors's own servers, whose calls keep the chat's normal approvals: a bot gets the
   * schedule tool here, beside its preapproved control tool, so a schedule it proposes is
   * approved by the person.
   */
  extraMcp?: McpServer[];
  /** Run on this person's own AI login on the machine (ProviderRegistry.personHome). */
  person?: string;
  /**
   * Only Concors's own servers, and no built-in tools: a bot answering a direct message
   * (bots/manager.ts). Only harnesses that can honour it (`supportsLockdown`) are started so.
   */
  lockdown?: boolean;
}

/** Harnesses that can run with no built-in tools and only the MCP servers given. */
export function supportsLockdown(config: Pick<ProviderConfig, "engine">): boolean {
  return config.engine === "claude";
}
export type AgentProviderFactory = (
  cwd: string,
  onInput: InputHandler,
  provider?: AgentProviderId,
  tools?: AgentToolContext,
) => ConversationProvider;
/**
 * Whether an agent can load a machine-wide MCP server. Pi manages MCP itself, a provider may opt
 * out, and Codex speaks HTTP and stdio but not SSE; those simply go without that server.
 */
export function usesMcpServer(config: ProviderConfig, server: McpServer): boolean {
  if (["pi", "omp"].includes(config.engine)) return false;
  if (config.params?.supportsMcpServers === false) return false;
  return !(config.engine === "codex" && server.type === "sse");
}
export function providerFactory(registry: ProviderRegistry): AgentProviderFactory {
  return (cwd, onInput, provider = "codex", tools = {}) => {
    const original = registry.config(provider);
    const concors = [...(tools.mcp ? [tools.mcp] : []), ...(tools.extraMcp ?? [])];
    const own = (original.params?.mcpServers ?? []).filter(
      (s) => !concors.some((server) => server.name === s.name),
    );
    const config = {
      ...original,
      params: {
        ...original.params,
        // The machine's servers, those set for this provider (which win on a name), then Concors's.
        // Locked down, Concors's alone: the person's own servers reach their accounts and files.
        mcpServers: tools.lockdown
          ? concors.filter((server) => usesMcpServer(original, server))
          : [
              ...registry
                .mcpServers()
                .filter(
                  (server) =>
                    usesMcpServer(original, server) &&
                    !concors.some((c) => c.name === server.name) &&
                    !own.some((s) => s.name === server.name),
                ),
              ...own,
              ...concors.filter((server) => usesMcpServer(original, server)),
            ],
      },
    };
    const baseLaunch = registry.launcher(config, true, tools.person);
    const launch: typeof baseLaunch = (command, args, directory, env) =>
      baseLaunch(command, args, directory, { ...env, ...tools.env });
    if (tools.lockdown && !supportsLockdown(config))
      throw new Error(`${config.label} cannot run without its own tools.`);
    switch (config.engine) {
      case "claude":
        return new ClaudeProvider(
          cwd,
          onInput,
          undefined,
          launch,
          tools.person
            ? registry.personHome(config.engine, tools.person)
            : registry.credentialDir(config),
          config.params?.mcpServers,
          tools.lockdown,
        );
      case "opencode":
        return new OpenCodeProvider(cwd, onInput, launch, config.params?.mcpServers);
      case "pi":
      case "omp":
        return new PiProvider(cwd, onInput, launch, config.engine, {
          ...process.env,
          ...config.env,
          ...tools.env,
        });
      case "acp":
        return new AcpProvider(cwd, onInput, config, launch);
      case "codex":
        return new CodexAppServer(
          launch("codex", ["app-server", "--listen", "stdio://"], cwd),
          onInput,
          config.params?.mcpServers,
        );
    }
  };
}
export const createProvider: AgentProviderFactory = (cwd, onInput, provider, tools) =>
  providerFactory(new ProviderRegistry())(cwd, onInput, provider, tools);
