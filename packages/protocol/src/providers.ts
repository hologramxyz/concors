import { z } from "zod";
import { AgentPlanUsageSchema } from "./agent-usage.ts";
import { NativeSessionPageSchema } from "./native-sessions.ts";
import { AgentAccountActionSchema, AgentAccountSchema } from "./agent-accounts.ts";

/** Daemons that manage per-subscription credential homes and provider-level account flows. */
export const PROVIDER_SUBSCRIPTIONS_CAPABILITY = "provider-subscriptions";
/** Daemons that can read plan limits for a provider configuration without an open chat. */
export const PROVIDER_USAGE_CAPABILITY = "provider-plan-usage";
/** The daemon lists the folders its agent CLIs were recently used in (`recent-folders`). */
export const RECENT_AGENT_FOLDERS_CAPABILITY = "recent-agent-folders";
/**
 * The daemon can hold several Google accounts for Antigravity, each signed in to its own `agy`
 * folder, and switch the machine between them. Only Linux daemons offer it: on macOS and Windows
 * `agy` keeps its Google sign-in in the system's credential store under one fixed name, so a
 * computer there has exactly one Google account for Antigravity.
 */
export const ANTIGRAVITY_SUBSCRIPTIONS_CAPABILITY = "antigravity-subscriptions";
/**
 * Kinds of account a machine can hold several of, each in an isolated credential home: Claude,
 * ChatGPT (Codex) and Google (Antigravity). Antigravity runs on the shared `acp` engine, so a
 * configuration's kind is `subscriptionEngine`, not always its `engine`.
 */
export const SUBSCRIPTION_ENGINES = ["claude", "codex", "antigravity"] as const;
export type SubscriptionEngine = (typeof SUBSCRIPTION_ENGINES)[number];

export const ProviderIdSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z][a-z0-9_-]*$/);
export const ProviderEngineSchema = z.enum(["codex", "claude", "opencode", "pi", "omp", "acp"]);
export const McpServerSchema = z.discriminatedUnion("type", [
  z.object({
    name: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-zA-Z0-9_-]+$/),
    type: z.literal("stdio"),
    command: z.string().min(1).max(4096),
    args: z.array(z.string().max(4096)).max(64).default([]),
    env: z.record(z.string(), z.string().max(16000)).optional(),
  }),
  z.object({
    name: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-zA-Z0-9_-]+$/),
    type: z.enum(["http", "sse"]),
    url: z.string().url().max(4096),
    headers: z.record(z.string(), z.string().max(16000)).optional(),
  }),
]);
export type McpServer = z.infer<typeof McpServerSchema>;
/**
 * MCP servers set once for the whole machine, which every agent that supports MCP loads beside
 * its own CLI configuration. Their secrets (env values, headers) stay on the machine: clients see
 * the names, and leave a value null when saving to keep the stored one.
 */
export const MACHINE_MCP_SERVERS_CAPABILITY = "machine-mcp-servers";
/** Settings can list the plugins Claude Code and Codex have installed, and turn them on or off. */
export const MACHINE_PLUGINS_CAPABILITY = "machine-plugins";
export const MACHINE_PLUGINS_LIST_CAPABILITY = "machine-plugins-list";
/**
 * A plugin an agent CLI has installed on the machine: skills, commands, hooks and MCP servers it
 * adds to every chat. The CLI owns installing them; Concors lists them and turns them on or off.
 */
export const AgentPluginSchema = z.object({
  /** As the CLI names it, `<plugin>@<marketplace>`. */
  id: z.string().min(1).max(300),
  name: z.string().max(200),
  marketplace: z.string().max(200),
  version: z.string().max(100).nullable(),
  description: z.string().max(1000).nullable(),
  enabled: z.boolean(),
  /** Whether Concors can turn it on or off: one an organization manages, or a project's, cannot. */
  canToggle: z.boolean(),
});
export type AgentPlugin = z.infer<typeof AgentPluginSchema>;
const ProviderPluginListSchema = z.object({
  id: z.enum(["claude", "codex"]),
  outcome: z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), plugins: z.array(AgentPluginSchema).max(500) }),
    z.object({ status: z.literal("error"), message: z.string() }),
  ]),
});
export type ProviderPluginList = z.infer<typeof ProviderPluginListSchema>;
/** The schedule tools Concors itself serves to every agent; no user server may take its name. */
export const RESERVED_MCP_SERVER_NAMES = ["concors-schedules", "concors-next-steps"] as const;
const McpName = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z0-9_-]+$/);
const SecretKeys = z.array(z.string().max(200)).max(64);
export const McpServerSummarySchema = z.discriminatedUnion("type", [
  z.object({
    name: McpName,
    type: z.literal("stdio"),
    command: z.string().max(4096),
    args: z.array(z.string().max(4096)).max(64),
    envKeys: SecretKeys,
  }),
  z.object({
    name: McpName,
    type: z.enum(["http", "sse"]),
    url: z.string().max(4096),
    headerKeys: SecretKeys,
  }),
]);
export type McpServerSummary = z.infer<typeof McpServerSummarySchema>;
const KeptSecrets = z.record(z.string().min(1).max(200), z.string().max(16000).nullable());
export const McpServerInputSchema = z.discriminatedUnion("type", [
  z.object({
    name: McpName,
    type: z.literal("stdio"),
    command: z.string().min(1).max(4096),
    args: z.array(z.string().max(4096)).max(64).default([]),
    env: KeptSecrets.optional(),
  }),
  z.object({
    name: McpName,
    type: z.enum(["http", "sse"]),
    url: z.string().url().max(4096),
    headers: KeptSecrets.optional(),
  }),
]);
export type McpServerInput = z.infer<typeof McpServerInputSchema>;
export const ProviderConfigSchema = z.object({
  id: ProviderIdSchema,
  label: z.string().trim().min(1).max(100),
  engine: ProviderEngineSchema,
  command: z.array(z.string().min(1).max(4096)).min(1).max(64),
  enabled: z.boolean(),
  env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string().max(16000)).optional(),
  models: z.array(z.string().min(1).max(1024)).max(4096).optional(),
  /** A user-chosen name for the account. Without one, clients show the signed-in identity. */
  accountNickname: z.string().trim().min(1).max(100).optional(),
  params: z
    .object({
      supportsMcpServers: z.boolean().optional(),
      mcpServers: z.array(McpServerSchema).max(32).optional(),
    })
    .optional(),
  /**
   * Marks this configuration as one signed-in subscription of its engine ("Work", "Personal").
   * The daemon gives it an isolated credential home so several subscriptions of the same
   * engine stay signed in side by side; credentials themselves never leave the machine.
   */
  subscription: z.object({ nickname: z.string().trim().min(1).max(100) }).optional(),
});
export type ProviderConfig = z.infer<typeof ProviderConfigSchema>;
/**
 * Which kind of account a configuration signs in with, when a machine can hold several of that
 * kind: Claude and Codex by their engine; Antigravity, which runs on the shared ACP engine, by its
 * preset and by the account configurations added for it (only Antigravity's are ACP ones).
 */
export function subscriptionEngine(
  config: Pick<ProviderConfig, "id" | "engine" | "subscription">,
): SubscriptionEngine | undefined {
  if (config.engine === "claude" || config.engine === "codex") return config.engine;
  if (config.engine === "acp" && (config.id === "antigravity" || config.subscription))
    return "antigravity";
  return undefined;
}
export type ProviderPreset = ProviderConfig & {
  /**
   * How Install puts the CLI in the daemon's private provider directory. An `npm` agent CLI names
   * its bare package and is installed at its newest release: vendors gate new models on the CLI
   * version, and the daemon offers updates for it anyway. An `npx` ACP adapter names the exact
   * version its `command` was audited with, because nothing updates it afterwards. A `script` CLI
   * is not on npm: Install runs its vendor's own installer (macOS/Linux shell script or Windows
   * PowerShell script), which puts it where that vendor's guide does and keeps it updated itself.
   */
  install?:
    | { kind: "npm" | "npx"; package: string; bin?: string }
    | { kind: "script"; unix: string; windows: string };
  installLink: string;
};
/**
 * The installed CLI's version against its newest published release. `updateCommand` is what
 * "Update" runs on the machine; without one the CLI was installed in a way the daemon cannot
 * update safely, and the user updates it themselves.
 */
export const ProviderVersionSchema = z.object({
  installed: z.string().max(100).optional(),
  latest: z.string().max(100).optional(),
  updateAvailable: z.boolean(),
  updateCommand: z.string().max(1000).optional(),
  updating: z.boolean().optional(),
  updateError: z.string().max(2000).optional(),
});
export type ProviderVersion = z.infer<typeof ProviderVersionSchema>;
export const ProviderStatusSchema = ProviderConfigSchema.omit({ env: true, params: true }).extend({
  /** Whether this account is the one every chat on the machine uses for its engine. */
  active: z.boolean().optional(),
  envKeys: z.array(z.string()),
  params: z.object({ supportsMcpServers: z.boolean().optional() }).optional(),
  mcpServerNames: z.array(z.string()).optional(),
  installed: z.boolean(),
  customized: z.boolean(),
  canInstall: z.boolean(),
  installLink: z.string().optional(),
  installStatus: z.enum(["idle", "installing", "installed", "failed"]),
  error: z.string().optional(),
  version: ProviderVersionSchema.optional(),
});
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>;
export const RecentAgentFolderSchema = z.object({
  directory: z.string().min(1).max(4096),
  /** The agent CLI used there most recently. */
  provider: ProviderIdSchema,
  updatedAt: z.string().datetime(),
});
export type RecentAgentFolder = z.infer<typeof RecentAgentFolderSchema>;
export const ProviderRequestSchema = z.object({
  type: z.literal("provider.request"),
  requestId: z.string().uuid(),
  operation: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("sessions-list"),
      projectId: z.string().uuid(),
      directory: z.string().min(1).max(4096),
      provider: ProviderIdSchema,
      cursor: z.string().min(1).max(4096).optional(),
      query: z.string().max(200).optional(),
      refresh: z.boolean().optional(),
    }),
    /**
     * The folders on this machine where an installed agent CLI was used most recently, newest
     * first, read from the CLIs' own session history. Only folders that still exist are listed.
     */
    z.object({ kind: z.literal("recent-folders") }),
    /** `checkVersions` also re-reads installed CLI versions and their latest releases now. */
    z.object({ kind: z.literal("list"), checkVersions: z.boolean().optional() }),
    z.object({
      kind: z.literal("save"),
      config: ProviderConfigSchema,
      expectedRevision: z.number().int().nonnegative(),
      removeEnv: z.array(z.string()).max(64).optional(),
    }),
    z.object({
      kind: z.literal("remove"),
      id: ProviderIdSchema,
      expectedRevision: z.number().int().nonnegative(),
    }),
    z.object({ kind: z.literal("install"), id: ProviderIdSchema }),
    /** Updates an installed CLI to its latest release with the version's `updateCommand`. */
    z.object({ kind: z.literal("update"), id: ProviderIdSchema }),
    /** Plan limits for the account behind a provider configuration, without an open session. */
    z.object({ kind: z.literal("usage"), id: ProviderIdSchema }),
    /** Sign-in state of the account behind a provider configuration, without an open session. */
    z.object({
      kind: z.literal("account"),
      id: ProviderIdSchema,
      action: AgentAccountActionSchema,
    }),
    /** Replaces the machine-wide MCP servers; a null secret keeps the value stored under its name. */
    z.object({
      kind: z.literal("mcp-save"),
      servers: z.array(McpServerInputSchema).max(32),
      expectedRevision: z.number().int().nonnegative(),
    }),
    /** The plugins a Claude Code or Codex configuration has installed, for its own account. */
    z.object({ kind: z.literal("plugins"), id: ProviderIdSchema }),
    /** Installed plugins for the machine's enabled, installed Claude Code and Codex providers. */
    z.object({ kind: z.literal("plugins-list") }),
    /** Turns one of those plugins on or off; chats started afterwards follow it. */
    z.object({
      kind: z.literal("plugin-enable"),
      id: ProviderIdSchema,
      plugin: z.string().min(1).max(300),
      enabled: z.boolean(),
    }),
    /** Which subscription every chat on this machine uses for an engine; null = default account. */
    z.object({
      kind: z.literal("activate"),
      engine: z.enum(SUBSCRIPTION_ENGINES),
      id: ProviderIdSchema.nullable(),
      expectedRevision: z.number().int().nonnegative(),
    }),
  ]),
});
export type ProviderRequest = z.infer<typeof ProviderRequestSchema>;
export type ProviderOperation = ProviderRequest["operation"];
export const ProviderResultSchema = z.object({
  type: z.literal("provider.result"),
  requestId: z.string().uuid(),
  outcome: z.discriminatedUnion("status", [
    z.object({
      status: z.literal("ok"),
      revision: z.number().int().nonnegative(),
      providers: z.array(ProviderStatusSchema).max(128),
      sessions: NativeSessionPageSchema.optional(),
      folders: z.array(RecentAgentFolderSchema).max(50).optional(),
      account: AgentAccountSchema.optional(),
      usage: AgentPlanUsageSchema.optional(),
      /** The machine-wide MCP servers, without their secret values. */
      mcpServers: z.array(McpServerSummarySchema).max(32).optional(),
      plugins: z.array(AgentPluginSchema).max(500).optional(),
      pluginLists: z.array(ProviderPluginListSchema).max(2).optional(),
    }),
    z.object({ status: z.literal("error"), message: z.string() }),
  ]),
});
export type ProviderResult = z.infer<typeof ProviderResultSchema>;
