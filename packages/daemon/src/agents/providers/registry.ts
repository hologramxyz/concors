import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  type Dirent,
} from "node:fs";
import { join, dirname, delimiter } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import spawn from "cross-spawn";
import { z } from "zod";
import {
  McpServerSchema,
  ProviderConfigSchema,
  providerPresets,
  RESERVED_MCP_SERVER_NAMES,
  type McpServer,
  type McpServerInput,
  type McpServerSummary,
  subscriptionEngine,
  terminalProfileCli,
  type ProviderConfig,
  type ProviderRequest,
  type ProviderResult,
  type ProviderStatus,
} from "@concors/protocol";
import { resolveTerminalCommand } from "../../terminal/profiles.ts";
import { withPath } from "../../terminal/environment.ts";
import { killTree } from "../../host/kill-tree.ts";
import { restoreClaudeTranscript, shareClaudeHome } from "./claude-home.ts";
import type { launch } from "./launch.ts";
import { allowInstallScripts, ProviderVersions, type VersionTarget } from "./versions.ts";

/**
 * Appends the daemon's own runtime directory to a PATH. A packaged daemon ships node and npm
 * there, so npm-published CLIs install, run and update on machines without Node of their own;
 * the machine's own tools still win.
 */
function withRuntime(path: string | undefined): string {
  return [path, dirname(process.execPath)].filter(Boolean).join(delimiter);
}

const Saved = z.object({
  revision: z.number().int().nonnegative(),
  providers: z.array(ProviderConfigSchema).max(128),
  /** Per engine, the subscription every chat on this machine uses; absent = default account. */
  active: z.record(z.string(), z.string()).default({}),
  /** MCP servers every agent on this machine loads, whichever provider runs it. */
  mcpServers: z.array(McpServerSchema).max(32).default([]),
});
/**
 * The command that runs a vendor's own installer: its shell script piped to bash, failing if the
 * download does, or its PowerShell script on Windows.
 */
export function scriptInstall(
  install: { unix: string; windows: string },
  platform: NodeJS.Platform,
): { command: string; args: string[] } {
  if (platform === "win32")
    return {
      command: "powershell.exe",
      args: [
        "-NoLogo",
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        `irm '${install.windows}' | iex`,
      ],
    };
  return {
    command: "/bin/bash",
    args: ["-c", 'set -o pipefail; curl -fsSL "$1" | bash', "install", install.unix],
  };
}

/**
 * Where an Antigravity account keeps its sign-in. `agy` reads no environment variable for it, only
 * its `--gemini_dir` flag; the launcher turns this variable into that flag.
 */
export const GEMINI_DIR_KEY = "CONCORS_GEMINI_DIR";
/**
 * What an Antigravity account's folder shares with the machine's own: the conversations and what
 * each one wrote, so a chat carries on when the machine switches account, as Claude's do, and
 * `agy`'s setup (its MCP servers and plugins), so every account has the same tools.
 */
const SHARED_GEMINI_ENTRIES = [
  join("antigravity-cli", "conversations"),
  join("antigravity-cli", "brain"),
  "config",
];

/**
 * Whether this machine can hold several Google accounts for Antigravity. `agy` keeps its sign-in
 * inside `--gemini_dir` on Linux, but in the system's credential store, under one fixed name,
 * on macOS and Windows: a second account there would sign the first one out.
 */
export function holdsGoogleAccounts(platform: NodeJS.Platform = process.platform): boolean {
  return platform === "linux";
}

/** Machine-local configuration. Credential values never leave this service. */
export class ProviderRegistry {
  private saved: z.infer<typeof Saved>;
  private jobs = new Map<
    string,
    {
      status: "installing" | "installed" | "failed";
      error?: string | undefined;
      child?: ReturnType<typeof spawn>;
    }
  >();
  private receipts = new Map<string, ProviderResult>();
  private versions: ProviderVersions | undefined;
  private versionListeners = new Set<(ids: string[]) => void>();
  readonly directory: string;
  /** The machine's own Claude directory: the default account's, and every account's history. */
  readonly claudeHome: string;
  /** The machine's own `agy` folder: the default Google account's, and every account's chats. */
  readonly geminiHome: string;
  /** See `holdsGoogleAccounts`. */
  readonly googleAccounts: boolean;
  constructor(
    directory = join(process.env["CONCORS_DATA_DIR"] ?? join(homedir(), ".concors"), "providers"),
    claudeHome = process.env["CLAUDE_CONFIG_DIR"] || join(homedir(), ".claude"),
    { geminiHome = join(homedir(), ".gemini"), googleAccounts = holdsGoogleAccounts() } = {},
  ) {
    this.directory = directory;
    this.claudeHome = claudeHome;
    this.geminiHome = geminiHome;
    this.googleAccounts = googleAccounts;
    const path = join(directory, "config.json");
    this.saved = existsSync(path)
      ? Saved.parse(JSON.parse(readFileSync(path, "utf8")))
      : { revision: 0, providers: [], active: {}, mcpServers: [] };
  }
  get revision() {
    return this.saved.revision;
  }
  /** The machine-wide MCP servers, with their secrets, for the agents this daemon starts. */
  mcpServers(): McpServer[] {
    return this.saved.mcpServers;
  }
  /** The machine-wide MCP servers as clients see them: secret names without their values. */
  mcpSummaries(): McpServerSummary[] {
    return this.saved.mcpServers.map((server) =>
      server.type === "stdio"
        ? {
            name: server.name,
            type: "stdio",
            command: server.command,
            args: server.args,
            envKeys: Object.keys(server.env ?? {}),
          }
        : {
            name: server.name,
            type: server.type,
            url: server.url,
            headerKeys: Object.keys(server.headers ?? {}),
          },
    );
  }
  /**
   * Replaces the machine-wide MCP servers. A secret sent as null keeps the value already stored
   * for that server under the same name, so clients never need to hold one to edit a server.
   */
  private saveMcpServers(servers: McpServerInput[]) {
    const names = new Set<string>();
    const next = servers.map((input) => {
      if ((RESERVED_MCP_SERVER_NAMES as readonly string[]).includes(input.name))
        throw new Error(`"${input.name}" is the name of Concors's own tools. Choose another.`);
      if (names.has(input.name)) throw new Error(`Two MCP servers are named "${input.name}".`);
      names.add(input.name);
      const previous = this.saved.mcpServers.find((server) => server.name === input.name);
      const kept = (
        values: Record<string, string | null> | undefined,
        stored: Record<string, string> | undefined,
        what: string,
      ) => {
        const result: Record<string, string> = {};
        for (const [key, value] of Object.entries(values ?? {})) {
          const known = value ?? stored?.[key];
          if (known === undefined)
            throw new Error(`Enter a value for ${what} ${key} of "${input.name}".`);
          result[key] = known;
        }
        return result;
      };
      return McpServerSchema.parse(
        input.type === "stdio"
          ? {
              ...input,
              env: kept(input.env, previous?.type === "stdio" ? previous.env : undefined, "env"),
            }
          : {
              ...input,
              headers: kept(
                input.headers,
                previous && previous.type !== "stdio" ? previous.headers : undefined,
                "header",
              ),
            },
      );
    });
    this.saved.mcpServers = next;
  }
  configs(): ProviderConfig[] {
    return [
      ...providerPresets
        .map((p) => ProviderConfigSchema.parse(p))
        .filter((p) => !this.saved.providers.some((c) => c.id === p.id)),
      ...this.saved.providers,
    ];
  }
  config(id: string): ProviderConfig {
    const config = this.configs().find((p) => p.id === id);
    if (!config) throw new Error("This provider is not set up on this machine.");
    return config;
  }
  private persist() {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const temp = join(this.directory, `${randomUUID()}.tmp`);
    writeFileSync(temp, JSON.stringify(this.saved, null, 2), { mode: 0o600 });
    renameSync(temp, join(this.directory, "config.json"));
  }
  terminalEnvironment(): NodeJS.ProcessEnv {
    const bins = this.configs()
      .filter((c) => c.enabled)
      .map((c) => join(this.directory, c.id, "node_modules", ".bin"))
      .filter((path) => existsSync(path));
    // `claude` or `codex` typed into a terminal is the regular CLI, so it signs in with the
    // machine's active subscription exactly as chats do instead of looking in ~/.claude.
    const credentials = (["claude", "codex"] as const).flatMap((engine) => {
      const base = this.configs().find((c) => c.id === engine && c.engine === engine);
      return base ? Object.entries(this.credentialOverlay(base)) : [];
    });
    this.shareClaudeHome(Object.fromEntries(credentials)["CLAUDE_CONFIG_DIR"]);
    return withPath(
      { ...process.env, ...Object.fromEntries(credentials) },
      [...bins, withRuntime(process.env["PATH"])].join(delimiter),
    );
  }
  /** A subscription runs its engine's regular CLI; resolve binaries from the base configuration. */
  baseId(config: ProviderConfig): string {
    return config.subscription ? (subscriptionEngine(config) ?? config.engine) : config.id;
  }
  /**
   * Starts periodic version checks of the npm-published CLIs. Only the serving daemon opts in, so
   * tests and short-lived registries never spawn CLIs or reach the network. `busy` tells whether a
   * chat turn or a terminal is using a CLI; Concors-installed copies update once it is not.
   */
  startVersionChecks(busy: (id: string, engine: string) => boolean = () => true) {
    this.versions ??= new ProviderVersions(
      () => this.versionTargets(),
      (ids) => {
        for (const listener of this.versionListeners) listener(ids);
      },
      undefined,
      undefined,
      (target) => busy(target.id, target.engine),
    );
    this.versions.start();
  }
  /** The update of this provider's CLI in progress, if any; nothing should launch it until then. */
  pendingUpdate(config: ProviderConfig): Promise<void> | undefined {
    return this.versions?.pending(this.baseId(config));
  }
  /** Notified with base provider ids whose installed CLI changed version. */
  onVersionChange(listener: (ids: string[]) => void): () => void {
    this.versionListeners.add(listener);
    return () => this.versionListeners.delete(listener);
  }
  version(config: ProviderConfig) {
    return this.versions?.get(this.baseId(config));
  }
  private versionTargets(): VersionTarget[] {
    return this.configs().flatMap((config): VersionTarget[] => {
      const preset = providerPresets.find((p) => p.id === config.id);
      if (config.subscription || preset?.install?.kind !== "npm") return [];
      return [
        {
          id: config.id,
          label: config.label,
          engine: config.engine,
          package: preset.install.package,
          prefix: join(this.directory, config.id),
          executable: () => {
            try {
              const [command = "", ...args] = this.argv(config);
              const env = this.env(config);
              // Windows launches through cross-spawn by name; its .cmd shims hide the real path,
              // so versions are shown there but the install method is not inferred.
              if (process.platform === "win32") return { command, args, env };
              return {
                command: resolveTerminalCommand(command, [], process.platform, env).command,
                args,
                env,
              };
            } catch {
              return undefined;
            }
          },
        },
      ];
    });
  }
  /** The variable naming where a configuration's CLI keeps its sign-in, for kinds of account a
   * machine can hold several of. */
  static credentialEnvKey(
    config: Pick<ProviderConfig, "id" | "engine" | "subscription">,
  ): "CLAUDE_CONFIG_DIR" | "CODEX_HOME" | typeof GEMINI_DIR_KEY | undefined {
    const kind = subscriptionEngine(config);
    if (kind === "claude") return "CLAUDE_CONFIG_DIR";
    if (kind === "codex") return "CODEX_HOME";
    return kind === "antigravity" ? GEMINI_DIR_KEY : undefined;
  }
  /** Where this subscription's CLI keeps its sign-in, isolated from every other subscription. */
  credentialHome(config: ProviderConfig): string {
    return join(
      dirname(this.directory),
      "accounts",
      subscriptionEngine(config) ?? config.engine,
      config.id,
    );
  }
  /**
   * The machine-wide active subscription redirects its engine's regular configurations to the
   * subscription's credential home. A configuration with its own explicit credential directory,
   * and the subscription configurations themselves, are never redirected.
   */
  private credentialOverlay(config: ProviderConfig): Record<string, string> {
    const kind = subscriptionEngine(config);
    const key = ProviderRegistry.credentialEnvKey(config);
    if (!kind || !key || config.subscription || config.env?.[key]) return {};
    const activeId = this.saved.active[kind];
    const active = activeId
      ? this.saved.providers.find(
          (p) => p.id === activeId && p.subscription && subscriptionEngine(p) === kind,
        )
      : undefined;
    return active ? { [key]: active.env?.[key] ?? this.credentialHome(active) } : {};
  }
  /**
   * Claude keeps transcripts and the person's setup beside the sign-in, so an account's own
   * directory links them to the machine's (see claude-home.ts). Only directories Concors created
   * are touched; one the person configured is theirs to arrange.
   */
  private shareClaudeHome(home: string | undefined) {
    if (home && dirname(home) === join(dirname(this.directory), "accounts", "claude"))
      shareClaudeHome(home, this.claudeHome);
  }
  /**
   * Links an Antigravity account's conversations to the machine's own, so every account and the
   * default one see the same chats. Anything the account wrote before it was linked moves over
   * first. Only folders Concors created are touched.
   */
  private shareGeminiHome(home: string | undefined) {
    if (!home || dirname(home) !== join(dirname(this.directory), "accounts", "antigravity")) return;
    for (const name of SHARED_GEMINI_ENTRIES) {
      const shared = join(this.geminiHome, name);
      const own = join(home, name);
      try {
        mkdirSync(shared, { recursive: true });
        mkdirSync(dirname(own), { recursive: true, mode: 0o700 });
        const entry = lstatSync(own, { throwIfNoEntry: false });
        if (entry?.isSymbolicLink()) continue;
        if (entry?.isDirectory()) {
          for (const item of readdirSync(own))
            if (!existsSync(join(shared, item))) renameSync(join(own, item), join(shared, item));
          rmSync(own, { recursive: true, force: true });
        } else if (entry) continue;
        symlinkSync(shared, own, "dir");
      } catch {
        // Best effort: a chat that is not shared starts over under the other account.
      }
    }
  }
  /**
   * Brings a Claude conversation into the directory its chat runs under when it is only in
   * another Claude directory on this machine: the machine's own, another account's, or a history
   * set aside while two were merged. Best effort; a conversation found nowhere is left to the
   * caller, which starts a new session.
   */
  restoreClaudeConversation(providerId: string, threadId: string | null | undefined): void {
    if (!threadId) return;
    const config = this.config(providerId);
    if (config.engine !== "claude") return;
    const current =
      this.credentialDir(config) ?? config.env?.["CLAUDE_CONFIG_DIR"] ?? this.claudeHome;
    const homes = new Set<string>([this.claudeHome]);
    for (const candidate of this.configs())
      if (candidate.engine === "claude") {
        const home = this.credentialDir(candidate) ?? candidate.env?.["CLAUDE_CONFIG_DIR"];
        if (home) homes.add(home);
        if (candidate.subscription) homes.add(this.credentialHome(candidate));
      }
    // Accounts removed since keep their history in their directories.
    const accounts = join(dirname(this.directory), "accounts", "claude");
    try {
      for (const name of readdirSync(accounts)) homes.add(join(accounts, name));
    } catch {
      /* No accounts yet. */
    }
    try {
      restoreClaudeTranscript(current, [...homes], threadId);
    } catch {
      /* Left to the caller's recovery. */
    }
  }
  /** The credential home this configuration's conversations effectively run under. */
  credentialDir(config: ProviderConfig): string | undefined {
    const key = ProviderRegistry.credentialEnvKey(config);
    if (!key) return undefined;
    return this.credentialOverlay(config)[key] ?? config.env?.[key];
  }
  /**
   * Codex keeps authentication and conversation metadata under CODEX_HOME by default. Concors
   * changes CODEX_HOME when the active account changes, so pin SQLite-backed conversation state
   * separately. Existing conversations are recovered from whichever legacy account home contains
   * their thread before new conversations settle in the machine's shared state directory.
   */
  conversationEnvironment(providerId: string, threadId?: string | null): NodeJS.ProcessEnv {
    const config = this.config(providerId);
    if (config.engine !== "codex") return {};
    const preferred =
      config.env?.["CODEX_SQLITE_HOME"] ??
      process.env["CODEX_SQLITE_HOME"] ??
      join(dirname(this.directory), "codex-state");
    mkdirSync(preferred, { recursive: true, mode: 0o700 });
    if (!threadId) return { CODEX_SQLITE_HOME: preferred };
    const found = this.codexStateCandidates(config).find((home) =>
      this.codexHomeContainsThread(home, threadId),
    );
    return { CODEX_SQLITE_HOME: found ?? preferred };
  }
  private codexStateCandidates(config: ProviderConfig): string[] {
    const homes = new Set<string>();
    const add = (home?: string) => {
      if (home) homes.add(home);
    };
    add(config.env?.["CODEX_SQLITE_HOME"]);
    add(process.env["CODEX_SQLITE_HOME"]);
    add(join(dirname(this.directory), "codex-state"));
    add(this.credentialDir(config));
    add(config.env?.["CODEX_HOME"]);
    add(process.env["CODEX_HOME"]);
    add(join(homedir(), ".codex"));
    for (const candidate of this.configs())
      if (candidate.engine === "codex") {
        add(candidate.env?.["CODEX_SQLITE_HOME"]);
        add(candidate.env?.["CODEX_HOME"]);
        if (candidate.subscription) add(this.credentialHome(candidate));
      }
    // Removed subscriptions retain non-credential state so their conversations stay recoverable.
    const accounts = join(dirname(this.directory), "accounts", "codex");
    try {
      for (const entry of readdirSync(accounts, { withFileTypes: true }))
        if (entry.isDirectory()) add(join(accounts, entry.name));
    } catch {
      // A machine with no saved Codex accounts has no legacy account homes to inspect.
    }
    return [...homes];
  }
  private codexHomeContainsThread(home: string, threadId: string): boolean {
    let entries: Dirent<string>[];
    try {
      entries = readdirSync(home, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !/^state(?:_\d+)?\.sqlite$/.test(entry.name)) continue;
      let database: DatabaseSync | undefined;
      try {
        database = new DatabaseSync(join(home, entry.name), { readOnly: true });
        if (database.prepare("SELECT 1 FROM threads WHERE id = ? LIMIT 1").get(threadId))
          return true;
      } catch {
        // Older, busy, or partially initialized databases are not recovery candidates.
      } finally {
        database?.close();
      }
    }
    return this.legacyCodexSessionsContainThread(join(home, "sessions"), threadId);
  }
  private legacyCodexSessionsContainThread(root: string, threadId: string): boolean {
    const pending = [{ path: root, depth: 0 }];
    let inspected = 0;
    while (pending.length && inspected < 10_000) {
      const current = pending.pop();
      if (!current) break;
      try {
        for (const entry of readdirSync(current.path, { withFileTypes: true })) {
          inspected++;
          if (entry.isFile() && entry.name.includes(threadId)) return true;
          if (entry.isDirectory() && current.depth < 8)
            pending.push({ path: join(current.path, entry.name), depth: current.depth + 1 });
        }
      } catch {
        // Missing/unreadable legacy session trees are simply not candidates.
      }
    }
    return false;
  }
  private env(config: ProviderConfig): NodeJS.ProcessEnv {
    const bin = join(this.directory, this.baseId(config), "node_modules", ".bin");
    return withPath(
      { ...process.env, ...config.env },
      bin + delimiter + withRuntime(config.env?.["PATH"] ?? process.env["PATH"]),
    );
  }
  private argv(config: ProviderConfig): string[] {
    const preset = providerPresets.find((p) => p.id === config.id);
    // npx presets use a previously installed package, never an implicit download during discovery.
    if (
      preset?.install?.kind === "npx" &&
      JSON.stringify(config.command) === JSON.stringify(preset.command)
    ) {
      const pkg = preset.install.package.replace(/@[^@/]+$/, "");
      const root = join(this.directory, config.id, "node_modules", pkg);
      const meta = z
        .object({ name: z.string(), bin: z.union([z.string(), z.record(z.string(), z.string())]) })
        .parse(JSON.parse(readFileSync(join(root, "package.json"), "utf8")));
      const binary =
        typeof meta.bin === "string"
          ? meta.bin
          : (meta.bin[meta.name.split("/").at(-1) ?? meta.name] ??
            (Object.values(meta.bin).length === 1 ? Object.values(meta.bin)[0] : undefined));
      if (!binary)
        throw new Error("Package has multiple executables, so its command must be set explicitly.");
      return [process.execPath, join(root, binary), ...config.command.slice(3)];
    }
    return config.command;
  }
  installed(config: ProviderConfig): boolean {
    try {
      const [command, ...args] = this.argv(config);
      resolveTerminalCommand(command ?? "", args, process.platform, this.env(config));
      return true;
    } catch {
      return false;
    }
  }
  launcher(config: ProviderConfig, activeCredentials = true): typeof launch {
    if (!config.enabled) throw new Error("This provider is disabled on this machine.");
    if (!this.installed(config))
      throw new Error(`${config.label} is not installed on this machine.`);
    if (config.engine === "claude")
      this.shareClaudeHome(
        activeCredentials ? this.credentialDir(config) : config.env?.["CLAUDE_CONFIG_DIR"],
      );
    const antigravity = subscriptionEngine(config) === "antigravity";
    if (antigravity)
      this.shareGeminiHome(
        activeCredentials ? this.credentialDir(config) : config.env?.[GEMINI_DIR_KEY],
      );
    return (_provider, args, cwd, env) => {
      const [command, ...prefix] = this.argv(config);
      const merged = { ...env, ...this.env(config) };
      // Internal transport credentials/configuration belong to the adapter, even if a
      // profile supplies similarly named variables. Other profile variables win as usual.
      for (const [key, value] of Object.entries(env ?? {}))
        if (
          (config.engine === "opencode" &&
            [
              "OPENCODE_SERVER_USERNAME",
              "OPENCODE_SERVER_PASSWORD",
              "OPENCODE_CONFIG_CONTENT",
            ].includes(key)) ||
          (process.env[key] !== value && !(key in (config.env ?? {})))
        )
          merged[key] = value;
      // The machine-wide subscription choice is authoritative for conversations; account
      // sign-in flows address a specific credential home and skip it.
      if (activeCredentials) Object.assign(merged, this.credentialOverlay(config));
      // An Antigravity account's folder goes before `agy`'s subcommand, which every one reads.
      const { [GEMINI_DIR_KEY]: gemini, ...rest } = merged;
      const account =
        antigravity && gemini && terminalProfileCli(command ?? "") === "antigravity"
          ? [`--gemini_dir=${gemini}`]
          : [];
      const resolved = resolveTerminalCommand(command ?? "", [], process.platform, merged, cwd);
      return spawn(
        process.platform === "win32" ? (command ?? "") : resolved.command,
        [...account, ...prefix, ...args],
        { cwd, env: rest, stdio: "pipe", windowsHide: true },
      ) as ReturnType<typeof launch>;
    };
  }
  statuses(): ProviderStatus[] {
    return this.configs().map((config) => {
      const { env, params, ...publicConfig } = config;
      const preset = providerPresets.find((p) => p.id === config.id),
        job = this.jobs.get(config.id),
        version = this.version(config);
      const kind = subscriptionEngine(config);
      return {
        ...publicConfig,
        ...(kind
          ? {
              active: config.subscription
                ? this.saved.active[kind] === config.id
                : !this.saved.active[kind],
            }
          : {}),
        ...(params?.supportsMcpServers === undefined
          ? {}
          : { params: { supportsMcpServers: params.supportsMcpServers } }),
        mcpServerNames: params?.mcpServers?.map((s) => s.name) ?? [],
        envKeys: Object.keys(env ?? {}),
        installed: this.installed(config),
        customized: this.saved.providers.some((p) => p.id === config.id),
        canInstall: !!preset?.install,
        installLink: preset?.installLink,
        installStatus: job?.status ?? "idle",
        ...(job?.error ? { error: job.error } : {}),
        ...(version ? { version } : {}),
      };
    });
  }
  request(request: ProviderRequest): ProviderResult {
    const op = request.operation;
    if (op.kind !== "list" && this.receipts.has(request.requestId))
      return this.receipts.get(request.requestId) as ProviderResult;
    let result: ProviderResult;
    let cleanup: { path: string; authOnly: boolean } | undefined;
    const savedBefore = structuredClone(this.saved);
    try {
      if (op.kind === "sessions-list" || op.kind === "recent-folders")
        throw new Error("Use the session discovery service");
      if (op.kind === "account") throw new Error("Use the account service");
      if (op.kind === "usage") throw new Error("Use the plan usage service");
      if (op.kind === "plugins" || op.kind === "plugins-list" || op.kind === "plugin-enable")
        throw new Error("Use the plugin service");
      if (
        op.kind === "save" ||
        op.kind === "remove" ||
        op.kind === "activate" ||
        op.kind === "mcp-save"
      ) {
        if (op.expectedRevision !== this.saved.revision)
          throw new Error("Provider settings changed on another client. Reload before saving.");
        if (op.kind === "mcp-save") this.saveMcpServers(op.servers);
        else if (op.kind === "activate") {
          if (op.id) {
            const target = this.saved.providers.find((p) => p.id === op.id);
            if (!target?.subscription || subscriptionEngine(target) !== op.engine)
              throw new Error("Choose one of this engine's subscriptions.");
            this.saved.active = { ...this.saved.active, [op.engine]: op.id };
          } else {
            const { [op.engine]: _, ...rest } = this.saved.active;
            this.saved.active = rest;
          }
        } else if (op.kind === "save") {
          const config = ProviderConfigSchema.parse(op.config),
            previous = this.configs().find((p) => p.id === config.id);
          config.env = { ...previous?.env, ...config.env };
          config.params = { ...previous?.params, ...config.params };
          if (
            config.params.mcpServers?.length &&
            (["pi", "omp"].includes(config.engine) || config.params.supportsMcpServers === false)
          )
            throw new Error("This provider manages MCP through its own CLI configuration.");
          if (config.engine === "codex" && config.params.mcpServers?.some((s) => s.type === "sse"))
            throw new Error("Codex requires HTTP or stdio MCP servers.");
          config.env = Object.fromEntries(
            Object.entries(config.env).filter(([key]) => !op.removeEnv?.includes(key)),
          );
          if (config.subscription) {
            const key = ProviderRegistry.credentialEnvKey(config);
            if (!key)
              throw new Error("Subscriptions are available for Claude, ChatGPT and Antigravity.");
            if (providerPresets.some((p) => p.id === config.id))
              throw new Error("A built-in provider cannot become a subscription. Add a new one.");
            if (key === GEMINI_DIR_KEY) {
              if (!this.googleAccounts && !previous)
                throw new Error(
                  "This computer keeps one Google account for Antigravity, in its own credential store. Extra Google accounts need a Linux machine.",
                );
              if (terminalProfileCli(config.command[0] ?? "") !== "antigravity")
                throw new Error("An Antigravity account runs Antigravity's own CLI, agy.");
            }
            if (!config.env[key]) {
              const home = this.credentialHome(config);
              mkdirSync(home, { recursive: true, mode: 0o700 });
              config.env[key] = home;
              if (config.engine === "claude") this.shareClaudeHome(home);
              if (key === GEMINI_DIR_KEY) this.shareGeminiHome(home);
            }
          }
          if (!previous && this.configs().length >= 128) throw new Error("Provider limit reached");
          const savedIndex = this.saved.providers.findIndex((p) => p.id === config.id);
          this.saved.providers =
            savedIndex === -1
              ? [...this.saved.providers, config]
              : this.saved.providers.map((provider, index) =>
                  index === savedIndex ? config : provider,
                );
        } else {
          const removed = this.saved.providers.find((p) => p.id === op.id);
          this.saved.providers = this.saved.providers.filter((p) => p.id !== op.id);
          const kind = removed?.subscription ? subscriptionEngine(removed) : undefined;
          if (kind && this.saved.active[kind] === removed?.id) {
            const { [kind]: _, ...rest } = this.saved.active;
            this.saved.active = rest;
          }
          const key = removed?.subscription
            ? ProviderRegistry.credentialEnvKey(removed)
            : undefined;
          if (removed && key && removed.env?.[key] === this.credentialHome(removed))
            cleanup = {
              path: this.credentialHome(removed),
              // Codex historically stored conversation state beside auth.json. Preserve that
              // state for old chats while still removing the account credential.
              authOnly: removed.engine === "codex",
            };
        }
        this.saved.revision++;
        this.persist();
        // Removing a subscription is its sign-out: saved credentials must not linger on disk.
        // Its conversations are the person's, so they move to the shared history first; the
        // removal then deletes the links, never what they point to.
        if (cleanup && !cleanup.authOnly) {
          this.shareClaudeHome(cleanup.path);
          this.shareGeminiHome(cleanup.path);
        }
        if (cleanup)
          rmSync(cleanup.authOnly ? join(cleanup.path, "auth.json") : cleanup.path, {
            recursive: !cleanup.authOnly,
            force: true,
          });
      }
      if (op.kind === "install") this.install(op.id);
      if (op.kind === "update") {
        const config = this.config(op.id);
        const target = this.versionTargets().find((t) => t.id === this.baseId(config));
        if (!this.versions || !target)
          throw new Error(`${config.label} can't be updated from Concors.`);
        this.versions.update(target);
      }
      if (op.kind === "list" && op.checkVersions) void this.versions?.check();
      result = {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "ok",
          revision: this.saved.revision,
          providers: this.statuses(),
          mcpServers: this.mcpSummaries(),
        },
      };
    } catch (error) {
      this.saved = savedBefore;
      result = {
        type: "provider.result",
        requestId: request.requestId,
        outcome: {
          status: "error",
          message: error instanceof Error ? error.message : "Could not update provider settings",
        },
      };
    }
    if (op.kind !== "list") {
      if (this.receipts.size > 256) this.receipts.delete(this.receipts.keys().next().value ?? "");
      this.receipts.set(request.requestId, result);
    }
    return result;
  }
  private install(id: string) {
    if (this.jobs.get(id)?.status === "installing") return;
    if ([...this.jobs.values()].filter((j) => j.status === "installing").length >= 2)
      throw new Error("Wait for the current installations to finish.");
    const preset = providerPresets.find((p) => p.id === id);
    if (!preset?.install)
      throw new Error("Use the provider's installation guide, then configure its executable here.");
    const env = withPath(process.env, withRuntime(process.env["PATH"]));
    let child: ReturnType<typeof spawn>;
    if (preset.install.kind === "script") {
      // The vendor's own installer puts the CLI where its guide says (a directory
      // login-path.ts keeps on the agents' PATH).
      const { command, args } = scriptInstall(preset.install, process.platform);
      child = spawn(command, args, { env, cwd: homedir(), stdio: "pipe", windowsHide: true });
    } else {
      const npm = resolveTerminalCommand("npm", [], process.platform, env);
      const prefix = join(this.directory, id);
      mkdirSync(prefix, { recursive: true, mode: 0o700 });
      // An agent CLI starts at its newest release rather than the one current when its preset was
      // written, which would be reported as outdated straight away and could hide new models.
      // `--save-exact` records the version that was actually installed.
      const spec =
        preset.install.kind === "npm" ? `${preset.install.package}@latest` : preset.install.package;
      allowInstallScripts(prefix, preset.install.package);
      child = spawn(
        process.platform === "win32" ? "npm" : npm.command,
        [
          "install",
          "--prefix",
          prefix,
          "--no-audit",
          "--no-fund",
          "--save-exact",
          "--ignore-scripts=false",
          spec,
        ],
        { env, cwd: prefix, stdio: "pipe", windowsHide: true },
      );
    }
    const job = {
      status: "installing" as "installing" | "installed" | "failed",
      child,
      error: undefined as string | undefined,
    };
    this.jobs.set(id, job);
    child.stdout?.resume();
    child.stderr?.resume();
    const timer = setTimeout(() => {
      job.error = "Installation timed out. Check the machine's network and retry.";
      killTree(child);
    }, 300000);
    child.once("error", () => {
      clearTimeout(timer);
      job.status = "failed";
      job.error =
        preset.install?.kind === "script"
          ? "Could not start the installer on this machine."
          : "Could not start npm on this machine.";
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      job.status = code === 0 && !job.error ? "installed" : "failed";
      // A vendor's installer can succeed and still leave the CLI somewhere the agents do not look.
      if (
        job.status === "installed" &&
        preset.install?.kind === "script" &&
        !this.installed(this.config(id))
      ) {
        job.status = "failed";
        job.error = "Installed, but Concors cannot find it. Restart Concors, then try again.";
      }
      if (job.status === "failed")
        job.error ??= `Installation failed (exit ${code ?? "unknown"}). Check the provider's installation guide.`;
      else {
        const config = this.config(id);
        const previous = { ...this.saved };
        this.saved.providers = [
          ...this.saved.providers.filter((p) => p.id !== id),
          { ...config, enabled: true },
        ];
        this.saved.revision++;
        try {
          this.persist();
        } catch {
          this.saved = previous;
          job.status = "failed";
          job.error = "Installed, but could not save provider settings.";
        }
      }
    });
  }
  close() {
    this.versions?.close();
    for (const job of this.jobs.values())
      if (job.status === "installing" && job.child) killTree(job.child);
  }
}
