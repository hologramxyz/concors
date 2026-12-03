import { ProviderRegistry } from "./registry.ts";
import { AcpProvider } from "./acp.ts";
import type { AgentProviderId, McpServer, ProviderConfig } from "@concors/protocol";
import { CodexAppServer } from "../codex/app-server.ts";
import { teammateCodexArgs } from "../codex/teammate-permissions.ts";
import { ClaudeProvider } from "./claude.ts";
import { OpenCodeProvider } from "./opencode.ts";
import { PiProvider } from "./pi.ts";
import type { ConversationProvider, InputHandler } from "./contract.ts";
import { dirname, join } from "node:path";
import {
  defaultCodexHome,
  defaultOpenCodeConfigHome,
  openCodeLockdownEnv,
  prepareCodexLockdownHome,
  prepareOpenCodeLockdownHome,
} from "./lockdown.ts";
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

/**
 * Harnesses that can run with no built-in tools and only the MCP servers given: Claude Code by
 * its own options, Codex and OpenCode from a home of their own with everything off (lockdown.ts).
 * Pi and ACP agents have no such switch, so their bots cannot answer tags.
 */
export function supportsLockdown(config: Pick<ProviderConfig, "engine">): boolean {
  return ["claude", "codex", "opencode"].includes(config.engine);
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
    if (tools.lockdown && !supportsLockdown(config))
      throw new Error(`${config.label} cannot run without its own tools.`);
    const baseLaunch = registry.launcher(
      config,
      true,
      tools.person,
      tools.lockdown ? lockdownEnvironment(registry, config, tools) : {},
    );
    const launch: typeof baseLaunch = (command, args, directory, env) =>
      baseLaunch(command, args, directory, { ...env, ...tools.env });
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
        return new OpenCodeProvider(
          cwd,
          onInput,
          launch,
          config.params?.mcpServers,
          tools.lockdown,
        );
      case "pi":
      case "omp":
        return new PiProvider(cwd, onInput, launch, config.engine, {
          ...process.env,
          ...config.env,
          ...tools.env,
        });
      case "acp":
        return new AcpProvider(cwd, onInput, config, launch);
      case "codex": {
        // On a teammate's login, turns from someone below Admin run with secret files hidden
        // (codex/teammate-permissions.ts), everyone's own AI login on this machine included.
        // Windows passes these arguments through a shell shim, so it runs as before there.
        const teammate = !!tools.person && !tools.lockdown && process.platform !== "win32";
        return new CodexAppServer(
          launch(
            "codex",
            [
              "app-server",
              ...(teammate
                ? teammateCodexArgs([join(dirname(registry.directory), "accounts")])
                : []),
              "--listen",
              "stdio://",
            ],
            cwd,
          ),
          onInput,
          config.params?.mcpServers,
          { lockdown: !!tools.lockdown, teammate },
        );
      }
    }
  };
}

/**
 * Where a locked-down Codex or OpenCode runs from: a home of its own beside the sign-in it would
 * otherwise use (the person's, the active subscription's, or the machine's), written afresh.
 */
function lockdownEnvironment(
  registry: ProviderRegistry,
  config: ProviderConfig,
  tools: AgentToolContext,
): Record<string, string> {
  const root = join(dirname(registry.directory), "lockdown", config.engine);
  if (config.engine === "codex") {
    const source = tools.person
      ? registry.personHome(config.engine, tools.person)
      : (registry.credentialDir(config) ?? config.env?.["CODEX_HOME"] ?? defaultCodexHome());
    return { CODEX_HOME: prepareCodexLockdownHome(root, source) };
  }
  if (config.engine === "opencode") {
    const source = config.env?.["XDG_CONFIG_HOME"] ?? defaultOpenCodeConfigHome();
    const servers = (config.params?.mcpServers ?? []).filter(Boolean);
    return openCodeLockdownEnv(prepareOpenCodeLockdownHome(root, source), servers);
  }
  return {};
}
export const createProvider: AgentProviderFactory = (cwd, onInput, provider, tools) =>
  providerFactory(new ProviderRegistry())(cwd, onInput, provider, tools);
