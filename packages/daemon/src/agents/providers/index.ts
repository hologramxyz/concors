import { ProviderRegistry } from "./registry.ts";
import { AcpProvider } from "./acp.ts";
import {
  subscriptionEngine,
  type AgentProviderId,
  type McpServer,
  type ProviderConfig,
} from "@concors/protocol";
import { CodexAppServer } from "../codex/app-server.ts";
import { ClaudeProvider } from "./claude.ts";
import { OpenCodeProvider } from "./opencode.ts";
import { PiProvider } from "./pi.ts";
import type { ConversationProvider, InputHandler } from "./contract.ts";
export interface AgentToolContext {
  mcp?: McpServer;
  nextSteps?: { mcp: McpServer; begin: () => string };
  env?: NodeJS.ProcessEnv;
  instructions?: string;
  /** For this message only: asks the agent to give its project a folder, while it has none. */
  projectFolder?: () => string | undefined;
  /** Calls to `mcp` need no approval: see preapprovedTool. */
  preapproved?: boolean;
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
    const builtIn = [tools.mcp, tools.nextSteps?.mcp].filter(
      (server): server is McpServer => !!server && usesMcpServer(original, server),
    );
    const own = (original.params?.mcpServers ?? []).filter(
      (s) => !builtIn.some((server) => server.name === s.name),
    );
    const config = {
      ...original,
      params: {
        ...original.params,
        // The machine's servers, those set for this provider (which win on a name), then Concors's.
        mcpServers: [
          ...registry
            .mcpServers()
            .filter(
              (server) =>
                usesMcpServer(original, server) &&
                !builtIn.some((s) => s.name === server.name) &&
                !own.some((s) => s.name === server.name),
            ),
          ...own,
          ...builtIn,
        ],
      },
    };
    const baseLaunch = registry.launcher(config);
    const launch: typeof baseLaunch = (command, args, directory, env) =>
      baseLaunch(command, args, directory, { ...env, ...tools.env });
    switch (config.engine) {
      case "claude":
        return new ClaudeProvider(
          cwd,
          onInput,
          undefined,
          launch,
          registry.credentialDir(config),
          config.params?.mcpServers,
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
        return new AcpProvider(
          cwd,
          onInput,
          config,
          launch,
          // Plain `agy`, for the commands beside its ACP server, such as its usage.
          subscriptionEngine(config) === "antigravity"
            ? registry.launcher({ ...config, command: config.command.slice(0, 1) })
            : undefined,
          subscriptionEngine(config) === "antigravity"
            ? (registry.credentialDir(config) ?? registry.geminiHome)
            : undefined,
        );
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
