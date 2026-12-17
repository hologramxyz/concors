import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { providerPresets, ProviderRequestSchema } from "@concors/protocol";
import { GEMINI_DIR_KEY, ProviderRegistry, scriptInstall } from "./registry.ts";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.map((p) => rm(p, { recursive: true, force: true })));
  directories.length = 0;
  vi.unstubAllEnvs();
});
it("includes the audited six native providers, Antigravity and 38 opt-in ACP presets", () => {
  expect(providerPresets).toHaveLength(45);
  expect(new Set(providerPresets.map((p) => p.id)).size).toBe(45);
  expect(providerPresets.filter((p) => p.id.startsWith("acp-")).every((p) => !p.enabled)).toBe(
    true,
  );
  expect(providerPresets.find((p) => p.id === "omp")?.enabled).toBe(false);
});
it("persists private credentials without returning them and rejects stale edits", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-provider-settings-"));
  directories.push(root);
  const registry = new ProviderRegistry(root, join(root, "claude-home"));
  const config = {
    id: "custom-example",
    label: "Example",
    engine: "acp" as const,
    enabled: true,
    command: [process.execPath, "--version"],
    env: { EXAMPLE_KEY: "private-test-value" },
  };
  const request = ProviderRequestSchema.parse({
    type: "provider.request",
    requestId: randomUUID(),
    operation: { kind: "save", config, expectedRevision: 0 },
  });
  const result = registry.request(request);
  expect(result.outcome.status).toBe("ok");
  expect(JSON.stringify(result)).not.toContain("private-test-value");
  expect(registry.request(request)).toEqual(result);
  expect(
    new ProviderRegistry(root, join(root, "claude-home")).config(config.id).env?.["EXAMPLE_KEY"],
  ).toBe("private-test-value");
  if (process.platform !== "win32")
    expect((await stat(join(root, "config.json"))).mode & 0o077).toBe(0);
  const stale = registry.request({ ...request, requestId: randomUUID() });
  expect(stale.outcome.status).toBe("error");
  const replace = registry.request({
    ...request,
    requestId: randomUUID(),
    operation: { kind: "save", config: { ...config, env: {} }, expectedRevision: 1 },
  });
  expect(replace.outcome.status).toBe("ok");
  expect(registry.config(config.id).env?.["EXAMPLE_KEY"]).toBe("private-test-value");
  registry.request({
    ...request,
    requestId: randomUUID(),
    operation: {
      kind: "save",
      config: { ...config, env: {} },
      removeEnv: ["EXAMPLE_KEY"],
      expectedRevision: 2,
    },
  });
  expect(await readFile(join(root, "config.json"), "utf8")).not.toContain("private-test-value");
});
it("keeps subscriptions in creation order when an older account is renamed", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-provider-order-"));
  directories.push(root);
  const registry = new ProviderRegistry(root, join(root, "claude-home"));
  const save = (id: string, nickname: string, revision: number) =>
    registry.request({
      type: "provider.request",
      requestId: randomUUID(),
      operation: {
        kind: "save",
        expectedRevision: revision,
        config: {
          id,
          label: `Claude — ${nickname}`,
          engine: "claude",
          enabled: true,
          command: ["claude"],
          subscription: { nickname },
        },
      },
    });
  expect(save("claude-old", "Old", 0).outcome.status).toBe("ok");
  expect(save("claude-new", "New", 1).outcome.status).toBe("ok");
  expect(save("claude-old", "Renamed", 2).outcome.status).toBe("ok");
  expect(
    registry
      .statuses()
      .filter((provider) => provider.subscription)
      .map((provider) => provider.id),
  ).toEqual(["claude-old", "claude-new"]);
});
it("does not execute npx or download a preset while checking installed providers", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-provider-discovery-"));
  directories.push(root);
  const registry = new ProviderRegistry(root, join(root, "claude-home"));
  const preset = registry.config("acp-gemini");
  expect(registry.installed(preset)).toBe(false);
  expect(() => registry.launcher({ ...preset, enabled: true })).toThrow("not installed");
  expect(registry.statuses().find((p) => p.id === preset.id)).toMatchObject({
    installed: false,
    canInstall: true,
    installStatus: "idle",
  });
});
it("installs an agent CLI's newest release and an npx adapter's audited version", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-provider-install-"));
  directories.push(root);
  // A stand-in npm that records its arguments in the prefix it was asked to install into.
  const script = join(root, "npm.cjs");
  await writeFile(
    script,
    "const a=process.argv.slice(2);require('fs').writeFileSync(require('path').join(a[a.indexOf('--prefix')+1],'npm-args.json'),JSON.stringify(a));",
  );
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  await writeFile(
    join(root, process.platform === "win32" ? "npm.cmd" : "npm"),
    process.platform === "win32"
      ? `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`
      : `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(script)} "$@"\n`,
    { mode: 0o755 },
  );
  vi.stubEnv("PATH", root);
  const providers = join(root, "providers");
  const registry = new ProviderRegistry(providers, join(root, "claude-home"));
  const install = async (id: string) => {
    const result = registry.request(
      ProviderRequestSchema.parse({
        type: "provider.request",
        requestId: randomUUID(),
        operation: { kind: "install", id },
      }),
    );
    if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
    await vi.waitFor(
      () => expect(registry.statuses().find((p) => p.id === id)?.installStatus).toBe("installed"),
      { timeout: 10_000 },
    );
    return JSON.parse(await readFile(join(providers, id, "npm-args.json"), "utf8")) as string[];
  };
  const flags = ["--no-audit", "--no-fund", "--save-exact", "--ignore-scripts=false"];
  expect(await install("codex")).toEqual([
    "install",
    "--prefix",
    join(providers, "codex"),
    ...flags,
    "@openai/codex@latest",
  ]);
  expect(await install("acp-gemini")).toEqual([
    "install",
    "--prefix",
    join(providers, "acp-gemini"),
    ...flags,
    "@google/gemini-cli@0.52.0",
  ]);
  // npm 12 runs the CLI's own postinstall (which puts its binary in place) only when allowed.
  expect(JSON.parse(await readFile(join(providers, "acp-gemini", "package.json"), "utf8"))).toEqual(
    { allowScripts: { "@google/gemini-cli": true } },
  );
});
it.skipIf(process.platform === "win32")(
  "keeps each Google account in its own agy folder on Linux, sharing the machine's chats",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "concors-subscriptions-google-"));
    directories.push(root);
    // A stand-in `agy` that reports how it was started.
    const bin = join(root, "bin");
    await mkdir(bin);
    await writeFile(
      join(bin, "report.mjs"),
      `console.log(JSON.stringify({ args: process.argv.slice(2), env: process.env.${GEMINI_DIR_KEY} ?? null }));`,
    );
    await writeFile(
      join(bin, "agy"),
      `#!/bin/sh\nexec "${process.execPath}" "${join(bin, "report.mjs")}" "$@"\n`,
    );
    await chmod(join(bin, "agy"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env["PATH"] ?? ""}`);
    const gemini = join(root, "gemini");
    const registryOn = (googleAccounts: boolean) =>
      new ProviderRegistry(join(root, "providers"), join(root, "claude-home"), {
        geminiHome: gemini,
        googleAccounts,
      });
    const request = (registry: ProviderRegistry, operation: object) =>
      registry.request(
        ProviderRequestSchema.parse({
          type: "provider.request",
          requestId: randomUUID(),
          operation,
        }),
      );
    const work = {
      id: "antigravity-work",
      label: "Antigravity — Work",
      engine: "acp",
      enabled: true,
      command: ["agy", "acp", "--process-per-session"],
      subscription: { nickname: "Work" },
    };
    // On macOS and Windows `agy` keeps one Google sign-in for the whole computer.
    const refused = request(registryOn(false), { kind: "save", config: work, expectedRevision: 0 });
    expect(refused.outcome.status === "error" && refused.outcome.message).toMatch(/Linux machine/);
    const registry = registryOn(true);
    // Only Antigravity's own CLI can be an Antigravity account.
    const other = request(registry, {
      kind: "save",
      config: { ...work, id: "acp-work", command: ["gemini", "--acp"] },
      expectedRevision: 0,
    });
    expect(other.outcome.status).toBe("error");
    const saved = request(registry, { kind: "save", config: work, expectedRevision: 0 });
    if (saved.outcome.status !== "ok") throw new Error(saved.outcome.message);
    const home = join(root, "accounts", "antigravity", "antigravity-work");
    expect(registry.config("antigravity-work").env?.[GEMINI_DIR_KEY]).toBe(home);
    expect(
      Object.fromEntries(
        saved.outcome.providers
          .filter((p) => p.id.startsWith("antigravity"))
          .map((p) => [p.id, p.active]),
      ),
    ).toEqual({ antigravity: true, "antigravity-work": false });
    // Its chats are the machine's: the account's folder links to them.
    // So are agy's own MCP servers and plugins: `agy mcp add` on any account adds for all.
    for (const name of ["antigravity-cli/conversations", "antigravity-cli/brain", "config"])
      expect((await lstat(join(home, name))).isSymbolicLink()).toBe(true);

    const run = async (launch: ReturnType<ProviderRegistry["launcher"]>, args: string[]) => {
      const child = launch("antigravity", args, root);
      let output = "";
      child.stdout.on("data", (chunk) => (output += String(chunk)));
      await new Promise((done) => child.once("close", done));
      return JSON.parse(output) as { args: string[]; env: string | null };
    };
    const base = registry.config("antigravity");
    // The default account runs `agy` as it is; signing in an account addresses its own folder.
    expect(await run(registry.launcher(base), [])).toEqual({
      args: ["acp", "--process-per-session"],
      env: null,
    });
    expect(
      await run(registry.launcher(registry.config("antigravity-work"), false), ["--login"]),
    ).toEqual({
      args: [`--gemini_dir=${home}`, "acp", "--process-per-session", "--login"],
      env: null,
    });
    const activated = request(registry, {
      kind: "activate",
      engine: "antigravity",
      id: "antigravity-work",
      expectedRevision: 1,
    });
    expect(activated.outcome.status).toBe("ok");
    // Chats, and plain `agy` commands beside them, now run under the chosen account.
    expect(await run(registry.launcher(base), [])).toEqual({
      args: [`--gemini_dir=${home}`, "acp", "--process-per-session"],
      env: null,
    });
    expect(
      await run(registry.launcher({ ...base, command: ["agy"] }), ["usage", "--json"]),
    ).toEqual({ args: [`--gemini_dir=${home}`, "usage", "--json"], env: null });
    // Settings checks the default account itself, never the active one.
    expect(await run(registry.launcher(base, false), [])).toEqual({
      args: ["acp", "--process-per-session"],
      env: null,
    });

    // Removing the account signs it out; the chats it had stay the machine's.
    await writeFile(join(home, "antigravity-cli", "conversations", "chat.db"), "chat");
    const removed = request(registry, {
      kind: "remove",
      id: "antigravity-work",
      expectedRevision: 2,
    });
    if (removed.outcome.status !== "ok") throw new Error(removed.outcome.message);
    expect(removed.outcome.providers.find((p) => p.id === "antigravity")?.active).toBe(true);
    await expect(stat(home)).rejects.toThrow();
    expect(
      await readFile(join(gemini, "antigravity-cli", "conversations", "chat.db"), "utf8"),
    ).toBe("chat");
  },
);
it("preserves argv boundaries and credentials for a configured executable", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-provider-argv-"));
  directories.push(root);
  const script = join(root, "argument fixture.mjs");
  await writeFile(
    script,
    "console.log(JSON.stringify({args:process.argv.slice(2),key:process.env.EXAMPLE_KEY}));",
  );
  const registry = new ProviderRegistry(root, join(root, "claude-home"));
  const launch = registry.launcher({
    id: "example",
    label: "Example",
    engine: "acp",
    enabled: true,
    command: [process.execPath, script],
    env: { EXAMPLE_KEY: "fixture" },
  });
  const child = launch(
    "example",
    ["with spaces", "$(echo should-not-run)", '{"key":"value"}'],
    root,
  );
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
  });
  await new Promise<void>((done, reject) => {
    child.once("close", () => done());
    child.once("error", reject);
  });
  expect(JSON.parse(output)).toEqual({
    args: ["with spaces", "$(echo should-not-run)", '{"key":"value"}'],
    key: "fixture",
  });
});

it("keeps MCP headers and process environment private while preserving existing overrides", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-mcp-settings-"));
  directories.push(root);
  const registry = new ProviderRegistry(root, join(root, "claude-home"));
  const config = {
    ...registry.config("claude"),
    params: {
      mcpServers: [
        {
          name: "docs",
          type: "http" as const,
          url: "https://example.test/mcp",
          headers: { Authorization: "Bearer fixture-secret" },
        },
      ],
    },
  };
  const result = registry.request({
    type: "provider.request",
    requestId: randomUUID(),
    operation: { kind: "save", expectedRevision: 0, config },
  });
  expect(result.outcome.status).toBe("ok");
  expect(JSON.stringify(result)).not.toContain("fixture-secret");
  expect(registry.statuses().find((p) => p.id === "claude")?.mcpServerNames).toEqual(["docs"]);
  const edited = { ...registry.config("claude"), label: "Personal Claude", params: {} };
  registry.request({
    type: "provider.request",
    requestId: randomUUID(),
    operation: { kind: "save", expectedRevision: 1, config: edited },
  });
  expect(registry.config("claude").params?.mcpServers).toHaveLength(1);
  expect(JSON.stringify(registry.terminalEnvironment())).not.toContain("fixture-secret");
});

it("keeps private OpenCode transport settings authoritative without discarding account variables", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-provider-transport-"));
  directories.push(root);
  const script = join(root, "transport.mjs");
  await writeFile(
    script,
    "console.log(JSON.stringify([process.env.OPENCODE_SERVER_USERNAME,process.env.OPENCODE_SERVER_PASSWORD,process.env.OPENCODE_CONFIG_CONTENT,process.env.EXAMPLE_ACCOUNT]));",
  );
  const registry = new ProviderRegistry(root, join(root, "claude-home"));
  const launch = registry.launcher({
    id: "opencode-profile",
    label: "OpenCode profile",
    engine: "opencode",
    enabled: true,
    command: [process.execPath, script],
    env: {
      OPENCODE_SERVER_USERNAME: "profile-user",
      OPENCODE_SERVER_PASSWORD: "profile-password",
      OPENCODE_CONFIG_CONTENT: "profile-config",
      EXAMPLE_ACCOUNT: "own-account",
    },
  });
  const child = launch("opencode", [], root, {
    OPENCODE_SERVER_USERNAME: "concors",
    OPENCODE_SERVER_PASSWORD: "private-transport",
    OPENCODE_CONFIG_CONTENT: "adapter-config",
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += String(chunk);
  });
  await new Promise<void>((resolve, reject) => {
    child.once("close", () => resolve());
    child.once("error", reject);
  });
  expect(JSON.parse(output)).toEqual([
    "concors",
    "private-transport",
    "adapter-config",
    "own-account",
  ]);
});
it("provisions an isolated credential home for a subscription and removes it on delete", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-subscriptions-"));
  directories.push(root);
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  const config = {
    id: "claude-work",
    label: "Claude — Work",
    engine: "claude" as const,
    enabled: true,
    command: ["claude"],
    subscription: { nickname: "Work" },
  };
  const save = registry.request(
    ProviderRequestSchema.parse({
      type: "provider.request",
      requestId: randomUUID(),
      operation: { kind: "save", config, expectedRevision: 0 },
    }),
  );
  if (save.outcome.status !== "ok") throw new Error(save.outcome.message);
  const home = join(root, "accounts", "claude", "claude-work");
  expect(registry.config("claude-work").env?.["CLAUDE_CONFIG_DIR"]).toBe(home);
  expect((await stat(home)).isDirectory()).toBe(true);
  if (process.platform !== "win32") expect((await stat(home)).mode & 0o077).toBe(0);
  const status = save.outcome.providers.find((p) => p.id === "claude-work");
  expect(status?.subscription?.nickname).toBe("Work");
  expect(status?.envKeys).toContain("CLAUDE_CONFIG_DIR");
  // The credential home's location is an env value, and values never leave the machine.
  expect(JSON.stringify(save)).not.toContain(home);
  await writeFile(join(home, "credentials.json"), "fixture-oauth-token");
  const removal = registry.request(
    ProviderRequestSchema.parse({
      type: "provider.request",
      requestId: randomUUID(),
      operation: { kind: "remove", id: "claude-work", expectedRevision: 1 },
    }),
  );
  expect(removal.outcome.status).toBe("ok");
  await expect(stat(home)).rejects.toThrow();
});
it("shares Claude history across accounts and keeps it when a subscription is removed", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-subscriptions-history-"));
  directories.push(root);
  const machine = join(root, "claude-home");
  const registry = new ProviderRegistry(join(root, "providers"), machine);
  const save = (id: string, revision: number) =>
    registry.request(
      ProviderRequestSchema.parse({
        type: "provider.request",
        requestId: randomUUID(),
        operation: {
          kind: "save",
          expectedRevision: revision,
          config: {
            id,
            label: id,
            engine: "claude",
            enabled: true,
            command: ["claude"],
            subscription: { nickname: id },
          },
        },
      }),
    );
  save("claude-work", 0);
  save("claude-personal", 1);
  const work = join(root, "accounts", "claude", "claude-work");
  const personal = join(root, "accounts", "claude", "claude-personal");
  // A chat written under one account is found under the other and the default account.
  await mkdir(join(work, "projects", "-repo"), { recursive: true });
  await writeFile(join(work, "projects", "-repo", "chat.jsonl"), "{}\n");
  expect(await readFile(join(personal, "projects", "-repo", "chat.jsonl"), "utf8")).toBe("{}\n");
  expect(await readFile(join(machine, "projects", "-repo", "chat.jsonl"), "utf8")).toBe("{}\n");

  // An account from before sharing had its own transcripts; they move across on its next use.
  await rm(join(personal, "projects"));
  await mkdir(join(personal, "projects", "-repo"), { recursive: true });
  await writeFile(join(personal, "projects", "-repo", "older.jsonl"), "older\n");
  registry.request(
    ProviderRequestSchema.parse({
      type: "provider.request",
      requestId: randomUUID(),
      operation: { kind: "activate", engine: "claude", id: "claude-personal", expectedRevision: 2 },
    }),
  );
  registry.terminalEnvironment();
  expect(await readFile(join(machine, "projects", "-repo", "older.jsonl"), "utf8")).toBe("older\n");

  // Removing an account signs it out without taking its conversations with it.
  await rm(join(work, "projects"));
  await mkdir(join(work, "projects", "-repo"), { recursive: true });
  await writeFile(join(work, "projects", "-repo", "unlinked.jsonl"), "unlinked\n");
  const removal = registry.request(
    ProviderRequestSchema.parse({
      type: "provider.request",
      requestId: randomUUID(),
      operation: { kind: "remove", id: "claude-work", expectedRevision: 3 },
    }),
  );
  expect(removal.outcome.status).toBe("ok");
  await expect(stat(work)).rejects.toThrow();
  expect((await readdir(join(machine, "projects", "-repo"))).sort()).toEqual([
    "chat.jsonl",
    "older.jsonl",
    "unlinked.jsonl",
  ]);
});
it("gives Codex subscriptions their own CODEX_HOME and rejects unsupported engines", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-subscriptions-codex-"));
  directories.push(root);
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  const save = (config: object, expectedRevision: number) =>
    registry.request(
      ProviderRequestSchema.parse({
        type: "provider.request",
        requestId: randomUUID(),
        operation: { kind: "save", config, expectedRevision },
      }),
    );
  const base = { enabled: true, subscription: { nickname: "Personal" } };
  const codex = save(
    {
      ...base,
      id: "codex-personal",
      label: "Codex — Personal",
      engine: "codex",
      command: ["codex"],
    },
    0,
  );
  expect(codex.outcome.status).toBe("ok");
  expect(registry.config("codex-personal").env?.["CODEX_HOME"]).toBe(
    join(root, "accounts", "codex", "codex-personal"),
  );
  const rejected = save(
    { ...base, id: "pi-personal", label: "Pi — Personal", engine: "pi", command: ["pi"] },
    1,
  );
  expect(rejected.outcome.status).toBe("error");
  const builtin = save(
    { ...base, id: "claude", label: "Claude Code", engine: "claude", command: ["claude"] },
    1,
  );
  expect(builtin.outcome.status).toBe("error");
  expect(registry.revision).toBe(1);
});
it("keeps Codex conversation state stable and recovers threads from legacy account homes", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-subscriptions-codex-state-"));
  directories.push(root);
  const shared = join(root, "shared-codex-state");
  vi.stubEnv("CODEX_SQLITE_HOME", shared);
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  const saved = registry.request(
    ProviderRequestSchema.parse({
      type: "provider.request",
      requestId: randomUUID(),
      operation: {
        kind: "save",
        expectedRevision: 0,
        config: {
          id: "codex-work",
          label: "Codex — Work",
          engine: "codex",
          enabled: true,
          command: ["codex"],
          subscription: { nickname: "Work" },
        },
      },
    }),
  );
  expect(saved.outcome.status).toBe("ok");
  const legacyHome = join(root, "accounts", "codex", "codex-work");
  const threadId = randomUUID();
  const database = new DatabaseSync(join(legacyHome, "state_5.sqlite"));
  database.exec("CREATE TABLE threads (id TEXT PRIMARY KEY)");
  database.prepare("INSERT INTO threads (id) VALUES (?)").run(threadId);
  database.close();

  expect(registry.conversationEnvironment("codex")).toEqual({ CODEX_SQLITE_HOME: shared });
  expect(registry.conversationEnvironment("codex", randomUUID())).toEqual({
    CODEX_SQLITE_HOME: shared,
  });
  expect(registry.conversationEnvironment("codex", threadId)).toEqual({
    CODEX_SQLITE_HOME: legacyHome,
  });

  await writeFile(join(legacyHome, "auth.json"), "fixture-secret");
  const removed = registry.request(
    ProviderRequestSchema.parse({
      type: "provider.request",
      requestId: randomUUID(),
      operation: { kind: "remove", id: "codex-work", expectedRevision: 1 },
    }),
  );
  expect(removed.outcome.status).toBe("ok");
  await expect(stat(join(legacyHome, "auth.json"))).rejects.toThrow();
  expect((await stat(join(legacyHome, "state_5.sqlite"))).isFile()).toBe(true);
  expect(registry.conversationEnvironment("codex", threadId)).toEqual({
    CODEX_SQLITE_HOME: legacyHome,
  });
});
it("resolves a subscription's binaries from its engine's base installation", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-subscription-bin-"));
  directories.push(root);
  const bin = join(root, "providers", "claude", "node_modules", ".bin");
  await mkdir(bin, { recursive: true });
  const name = "claude" + (process.platform === "win32" ? ".cmd" : "");
  await writeFile(join(bin, name), "", { mode: 0o755 });
  vi.stubEnv("PATH", root);
  try {
    const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
    const result = registry.request(
      ProviderRequestSchema.parse({
        type: "provider.request",
        requestId: randomUUID(),
        operation: {
          kind: "save",
          config: {
            id: "claude-work",
            label: "Claude — Work",
            engine: "claude",
            enabled: true,
            command: ["claude"],
            subscription: { nickname: "Work" },
          },
          expectedRevision: 0,
        },
      }),
    );
    if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
    expect(result.outcome.providers.find((p) => p.id === "claude-work")?.installed).toBe(true);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("falls back to the daemon's own node and npm when the machine has none", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-runtime-path-"));
  directories.push(root);
  vi.stubEnv("PATH", root);
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  const result = registry.request(
    ProviderRequestSchema.parse({
      type: "provider.request",
      requestId: randomUUID(),
      operation: {
        kind: "save",
        config: {
          id: "custom-node",
          label: "Node",
          engine: "acp",
          enabled: true,
          command: ["node", "--version"],
        },
        expectedRevision: 0,
      },
    }),
  );
  if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
  expect(result.outcome.providers.find((p) => p.id === "custom-node")?.installed).toBe(true);
  // The machine's own tools come first; the bundled runtime is only a fallback.
  expect(registry.terminalEnvironment()["PATH"]?.split(delimiter)).toEqual([
    root,
    dirname(process.execPath),
  ]);
});

it("activates one subscription machine-wide and falls back to the default on removal", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-subscription-active-"));
  directories.push(root);
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  const request = (operation: object) =>
    registry.request(
      ProviderRequestSchema.parse({
        type: "provider.request",
        requestId: randomUUID(),
        operation,
      }),
    );
  const flags = (result: ReturnType<typeof registry.request>) =>
    result.outcome.status === "ok"
      ? Object.fromEntries(
          result.outcome.providers
            .filter((p) => ["claude", "claude-work"].includes(p.id))
            .map((p) => [p.id, p.active]),
        )
      : result.outcome.message;
  const save = request({
    kind: "save",
    config: {
      id: "claude-work",
      label: "Claude — Work",
      engine: "claude",
      enabled: true,
      command: ["claude"],
      subscription: { nickname: "Work" },
    },
    expectedRevision: 0,
  });
  // The default account is active until a subscription takes over, and conversations of the
  // engine's regular configurations run under the active subscription's credential home.
  expect(flags(save)).toEqual({ claude: true, "claude-work": false });
  expect(registry.credentialDir(registry.config("claude"))).toBeUndefined();
  const rejected = request({
    kind: "activate",
    engine: "claude",
    id: "codex",
    expectedRevision: 1,
  });
  expect(rejected.outcome.status).toBe("error");
  const activated = request({
    kind: "activate",
    engine: "claude",
    id: "claude-work",
    expectedRevision: 1,
  });
  expect(flags(activated)).toEqual({ claude: false, "claude-work": true });
  const home = join(root, "accounts", "claude", "claude-work");
  expect(registry.credentialDir(registry.config("claude"))).toBe(home);
  // `claude` typed into a terminal signs in with the same account as chats.
  expect(registry.terminalEnvironment()["CLAUDE_CONFIG_DIR"]).toBe(home);
  expect(registry.terminalEnvironment()["CODEX_HOME"]).toBe(process.env["CODEX_HOME"]);
  // The subscription itself and explicitly configured credential homes are never redirected.
  expect(registry.credentialDir(registry.config("claude-work"))).toBe(home);
  expect(
    registry.credentialDir({
      ...registry.config("claude"),
      env: { CLAUDE_CONFIG_DIR: "/custom/home" },
    }),
  ).toBe("/custom/home");
  // The machine remembers its choice across restarts.
  const reloaded = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  expect(reloaded.credentialDir(reloaded.config("claude"))).toBe(home);
  const removal = request({ kind: "remove", id: "claude-work", expectedRevision: 2 });
  if (removal.outcome.status !== "ok") throw new Error(removal.outcome.message);
  expect(removal.outcome.providers.find((p) => p.id === "claude")?.active).toBe(true);
  expect(registry.credentialDir(registry.config("claude"))).toBeUndefined();
  expect(registry.terminalEnvironment()["CLAUDE_CONFIG_DIR"]).toBe(
    process.env["CLAUDE_CONFIG_DIR"],
  );
});

it("keeps machine-wide MCP servers private, edits them without their secrets, and gives each agent what it can load", async () => {
  const root = await mkdtemp(join(tmpdir(), "concors-machine-mcp-"));
  directories.push(root);
  const registry = new ProviderRegistry(root, join(root, "claude-home"));
  const save = (servers: unknown[], revision = registry.revision) =>
    registry.request(
      ProviderRequestSchema.parse({
        type: "provider.request",
        requestId: randomUUID(),
        operation: { kind: "mcp-save", servers, expectedRevision: revision },
      }),
    );
  const saved = save([
    {
      name: "linear",
      type: "http",
      url: "https://mcp.linear.app/mcp",
      headers: { Authorization: "Bearer secret-linear-token" },
    },
    {
      name: "github",
      type: "stdio",
      command: "github-mcp",
      args: ["stdio"],
      env: { GITHUB_TOKEN: "secret-github-token" },
    },
    { name: "events", type: "sse", url: "https://events.example/sse" },
  ]);
  expect(saved.outcome).toMatchObject({
    status: "ok",
    mcpServers: [
      { name: "linear", type: "http", headerKeys: ["Authorization"] },
      { name: "github", type: "stdio", command: "github-mcp", envKeys: ["GITHUB_TOKEN"] },
      { name: "events", type: "sse", headerKeys: [] },
    ],
  });
  // Secrets stay on the machine: not in any result, but on disk for the agents.
  expect(JSON.stringify(saved)).not.toContain("secret-");
  expect(await readFile(join(root, "config.json"), "utf8")).toContain("secret-linear-token");
  // Editing a server sends null for a secret it keeps, and can add a new one.
  save([
    {
      name: "linear",
      type: "http",
      url: "https://mcp.linear.app/v2",
      headers: { Authorization: null, "X-Team": "core" },
    },
    { name: "github", type: "stdio", command: "github-mcp", args: [], env: { GITHUB_TOKEN: null } },
  ]);
  expect(registry.mcpServers()).toEqual([
    {
      name: "linear",
      type: "http",
      url: "https://mcp.linear.app/v2",
      headers: { Authorization: "Bearer secret-linear-token", "X-Team": "core" },
    },
    {
      name: "github",
      type: "stdio",
      command: "github-mcp",
      args: [],
      env: { GITHUB_TOKEN: "secret-github-token" },
    },
  ]);
  // A kept secret that was never stored, duplicate names, Concors's own name, and stale revisions fail.
  const failures = [
    save([
      { name: "notion", type: "http", url: "https://n.example/mcp", headers: { Token: null } },
    ]),
    save([
      { name: "a", type: "stdio", command: "x" },
      { name: "a", type: "stdio", command: "y" },
    ]),
    save([{ name: "concors-schedules", type: "stdio", command: "x" }]),
    save([], registry.revision - 1),
  ];
  for (const failure of failures) expect(failure.outcome.status).toBe("error");
  expect(registry.mcpServers().map((s) => s.name)).toEqual(["linear", "github"]);
});

it("loads machine MCP servers only where the agent can: no Pi, no opted-out provider, no SSE for Codex", async () => {
  const { usesMcpServer } = await import("./index.ts");
  const http = { name: "h", type: "http" as const, url: "https://h.example/mcp" };
  const sse = { name: "s", type: "sse" as const, url: "https://s.example/sse" };
  const config = (engine: string, params?: object) =>
    ({ id: engine, label: engine, engine, command: [engine], enabled: true, params }) as never;
  expect(usesMcpServer(config("claude"), http)).toBe(true);
  expect(usesMcpServer(config("claude"), sse)).toBe(true);
  expect(usesMcpServer(config("codex"), http)).toBe(true);
  expect(usesMcpServer(config("codex"), sse)).toBe(false);
  expect(usesMcpServer(config("pi"), http)).toBe(false);
  expect(usesMcpServer(config("acp", { supportsMcpServers: false }), http)).toBe(false);
});
it("offers Antigravity like the main agents, over its own ACP server", () => {
  const preset = providerPresets.find((p) => p.id === "antigravity");
  expect(preset).toMatchObject({
    engine: "acp",
    enabled: true,
    command: ["agy", "acp", "--process-per-session"],
  });
  expect(
    scriptInstall({ unix: "https://u/install.sh", windows: "https://w/install.ps1" }, "darwin"),
  ).toEqual({
    command: "/bin/bash",
    args: ["-c", 'set -o pipefail; curl -fsSL "$1" | bash', "install", "https://u/install.sh"],
  });
  const windows = scriptInstall(
    { unix: "https://u/install.sh", windows: "https://w/install.ps1" },
    "win32",
  );
  expect(windows.command).toBe("powershell.exe");
  expect(windows.args.at(-1)).toBe("irm 'https://w/install.ps1' | iex");
});
it.skipIf(process.platform === "win32")(
  "installs Antigravity with its own installer, and fails when the CLI is still not found",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "concors-provider-script-"));
    directories.push(root);
    const bin = join(root, "bin");
    await mkdir(bin);
    // A stand-in curl whose "installer" puts `agy` on the PATH, unless told to put it elsewhere.
    await writeFile(
      join(bin, "curl"),
      `#!/bin/sh\necho 'mkdir -p "$AGY_TARGET" && printf "#!/bin/sh\\n" > "$AGY_TARGET/agy" && chmod +x "$AGY_TARGET/agy"'\n`,
      { mode: 0o755 },
    );
    vi.stubEnv("PATH", `${bin}${delimiter}/usr/bin${delimiter}/bin`);
    const install = async (registry: ProviderRegistry) => {
      const result = registry.request(
        ProviderRequestSchema.parse({
          type: "provider.request",
          requestId: randomUUID(),
          operation: { kind: "install", id: "antigravity" },
        }),
      );
      if (result.outcome.status !== "ok") throw new Error(result.outcome.message);
      await vi.waitFor(
        () =>
          expect(registry.statuses().find((p) => p.id === "antigravity")?.installStatus).not.toBe(
            "installing",
          ),
        { timeout: 10_000 },
      );
      return registry.statuses().find((p) => p.id === "antigravity");
    };
    vi.stubEnv("AGY_TARGET", join(root, "elsewhere"));
    const lost = await install(new ProviderRegistry(join(root, "lost"), join(root, "claude")));
    expect(lost).toMatchObject({ installed: false, installStatus: "failed" });
    expect(lost?.error).toMatch(/cannot find it/);
    vi.stubEnv("AGY_TARGET", bin);
    const found = await install(new ProviderRegistry(join(root, "found"), join(root, "claude")));
    expect(found).toMatchObject({ installed: true, installStatus: "installed", canInstall: true });
  },
);
