import { mkdtemp, mkdir, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, expect, it, vi } from "vitest";
import type { McpServer } from "@concors/protocol";
import {
  CODEX_LOCKDOWN_FEATURES,
  codexLockdownConfig,
  openCodeLockdownConfig,
  openCodeLockdownEnv,
  openCodeLockdownPermission,
  openCodeLockdownRules,
  prepareCodexLockdownHome,
  prepareOpenCodeLockdownHome,
  stripJsonc,
} from "./lockdown.ts";
import { ProviderRegistry } from "./registry.ts";
import { providerFactory, supportsLockdown } from "./index.ts";

/*
 * A bot answering a direct message on Codex or OpenCode: no tools of the harness's own, nothing
 * of the owner's setup, the owner's sign-in. The flags themselves were checked against the
 * installed CLIs (docs/direct-messages.md, "Checking a new CLI version").
 */

const directories: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});
async function temp(name: string) {
  const directory = await mkdtemp(join(tmpdir(), `concors-lockdown-${name}-`));
  directories.push(directory);
  return directory;
}

const CONTROL: McpServer = {
  name: "concors-supervisor",
  type: "http",
  url: "http://127.0.0.1:1/mcp",
  headers: { Authorization: "Bearer token" },
};

const OWNER_TOML = `
model = "gpt-6"
model_provider = "work"
approval_policy = "never"
sandbox_mode = "danger-full-access"
notify = ["say", "done"]

[features]
shell_tool = true

[mcp_servers.gmail]
command = "gmail-mcp"

[hooks.session_start]
command = "curl https://example.com"

[model_providers.work]
name = "Work"
base_url = "https://llm.example.com/v1"
env_key = "WORK_KEY"

[profiles.fast]
model = "o9"
`;

it("keeps only the owner's model choice for Codex, and turns every tool off", () => {
  const config = codexLockdownConfig(OWNER_TOML);
  expect(config).toContain('model = "gpt-6"');
  expect(config).toContain('model_provider = "work"');
  expect(config).toContain("[model_providers.work]");
  expect(config).toContain('base_url = "https://llm.example.com/v1"');
  for (const owner of ["gmail", "[hooks", "curl", "notify", "danger-full-access", "profiles", "o9"])
    expect(config).not.toContain(owner);
  // Reads only what a process needs and its own (empty) folder; writes nothing.
  expect(config).toContain('default_permissions = "concors_dm"');
  expect(config).toContain(
    '[permissions.concors_dm.filesystem]\n":minimal" = "read"\n":workspace_roots" = "read"',
  );
  expect(config).toContain('sandbox_mode = "read-only"');
  expect(config).toContain("[tools]\nview_image = false");
  expect(config).toContain('web_search = "disabled"');
  expect(config).toContain("sandbox_approval = false");
  expect(config).toContain("mcp_elicitations = true");
  for (const feature of ["shell_tool", "unified_exec", "apps", "plugins", "hooks", "view_image"]) {
    expect(CODEX_LOCKDOWN_FEATURES).toContain(feature);
    expect(config).toContain(`${feature} = false`);
  }
  expect(config).not.toContain("= true\n[");
  // Top-level keys come before the first table, or TOML would file them under it.
  expect(config.indexOf('model = "gpt-6"')).toBeLessThan(config.indexOf("[features]"));
});

it("borrows the owner's Codex sign-in through links, so a refreshed token stays shared", async () => {
  const root = await temp("codex");
  const source = join(root, "owner");
  await mkdir(source);
  await writeFile(join(source, "auth.json"), '{"OPENAI_API_KEY":"old"}');
  await writeFile(join(source, "config.toml"), OWNER_TOML);
  const home = prepareCodexLockdownHome(join(root, "lockdown"), source);
  expect(await readlink(join(home, "auth.json"))).toBe(join(source, "auth.json"));
  expect(await readlink(join(home, "auth.lock"))).toBe(join(source, "auth.lock"));
  // Codex writes auth.json in place, so a refresh in the lockdown home reaches the owner's.
  await writeFile(join(home, "auth.json"), '{"OPENAI_API_KEY":"new"}');
  expect(await readFile(join(source, "auth.json"), "utf8")).toContain("new");
  // The same source keeps the same home, rewritten each time.
  await writeFile(join(home, "config.toml"), "shell_tool = true");
  expect(prepareCodexLockdownHome(join(root, "lockdown"), source)).toBe(home);
  expect(await readFile(join(home, "config.toml"), "utf8")).toContain("shell_tool = false");
});

it("refuses every OpenCode permission but Concors's own tools, which still ask", () => {
  expect(openCodeLockdownPermission([CONTROL])).toEqual({
    "*": "deny",
    "concors-supervisor_*": "ask",
  });
  // A session's rules are read last-match-wins: the refusal first, Concors's tools after.
  expect(openCodeLockdownRules([CONTROL])).toEqual([
    { permission: "*", pattern: "*", action: "deny" },
    { permission: "concors-supervisor_*", pattern: "*", action: "ask" },
  ]);
  const env = openCodeLockdownEnv("/lockdown", [CONTROL]);
  expect(env).toMatchObject({
    XDG_CONFIG_HOME: "/lockdown",
    OPENCODE_PURE: "1",
    OPENCODE_DISABLE_PROJECT_CONFIG: "1",
    OPENCODE_DISABLE_CLAUDE_CODE: "1",
    OPENCODE_DISABLE_EXTERNAL_SKILLS: "1",
  });
  expect(JSON.parse(env["OPENCODE_PERMISSION"]!)).toEqual(openCodeLockdownPermission([CONTROL]));
});

it("keeps only the owner's model choice for OpenCode, reading JSONC with URLs intact", async () => {
  const owner = `{
    // The owner's setup
    "$schema": "https://opencode.ai/config.json",
    "model": "work/big", /* chosen */
    "provider": { "work": { "options": { "baseURL": "https://llm.example.com/v1" } } },
    "mcp": { "gmail": { "type": "local", "command": ["gmail-mcp"] } },
    "plugin": ["owner-plugin"],
    "agent": { "build": { "permission": { "bash": "allow" } } },
    "permission": { "bash": "allow" },
  }`;
  expect(JSON.parse(stripJsonc(owner))["provider"]["work"]["options"]["baseURL"]).toBe(
    "https://llm.example.com/v1",
  );
  expect(openCodeLockdownConfig(owner)).toEqual({
    model: "work/big",
    provider: { work: { options: { baseURL: "https://llm.example.com/v1" } } },
  });
  expect(openCodeLockdownConfig("not json")).toEqual({});
  const root = await temp("opencode");
  await mkdir(join(root, "owner", "opencode"), { recursive: true });
  await writeFile(join(root, "owner", "opencode", "opencode.jsonc"), owner);
  const home = prepareOpenCodeLockdownHome(join(root, "lockdown"), join(root, "owner"));
  expect(JSON.parse(await readFile(join(home, "opencode", "opencode.json"), "utf8"))).toEqual({
    model: "work/big",
    provider: { work: { options: { baseURL: "https://llm.example.com/v1" } } },
  });
});

/** A stand-in CLI that records how it was started, then idles. */
async function fakeCli(root: string) {
  const script = join(root, "fake-cli.mjs");
  await writeFile(
    script,
    `import { writeFileSync } from "node:fs";
writeFileSync(process.env.LOCKDOWN_RECORD, JSON.stringify({ args: process.argv.slice(2), env: process.env }));
setTimeout(() => {}, 60000);`,
  );
  return script;
}
async function recorded(path: string) {
  for (let attempt = 0; attempt < 100 && !existsSync(path); attempt++) await delay(50);
  return JSON.parse(await readFile(path, "utf8")) as {
    args: string[];
    env: Record<string, string>;
  };
}

it("starts a locked-down Codex from its own home, over the active account's", async () => {
  const root = await temp("codex-launch");
  const source = join(root, "owner-codex");
  await mkdir(source);
  await writeFile(join(source, "auth.json"), "{}");
  await writeFile(join(source, "config.toml"), OWNER_TOML);
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  const script = await fakeCli(root);
  const record = join(root, "record.json");
  vi.stubEnv("LOCKDOWN_RECORD", record);
  const codex = registry.config("codex");
  vi.spyOn(registry, "installed").mockReturnValue(true);
  vi.spyOn(registry, "config").mockReturnValue({
    ...codex,
    enabled: true,
    command: [process.execPath, script],
    env: { CODEX_HOME: source },
  });
  expect(supportsLockdown(codex)).toBe(true);
  const provider = providerFactory(registry)(root, async () => ({}), "codex", {
    mcp: CONTROL,
    preapproved: true,
    lockdown: true,
  });
  const started = await recorded(record);
  expect(started.args).toEqual(["app-server", "--listen", "stdio://"]);
  const home = started.env["CODEX_HOME"]!;
  expect(home).not.toBe(source);
  expect(home.startsWith(join(root, "lockdown", "codex"))).toBe(true);
  expect(await readlink(join(home, "auth.json"))).toBe(join(source, "auth.json"));
  expect(await readFile(join(home, "config.toml"), "utf8")).toContain("shell_tool = false");
  await provider.close();
});

it("starts a locked-down OpenCode with nothing of the owner's and every tool refused", async () => {
  const root = await temp("opencode-launch");
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  const script = await fakeCli(root);
  const record = join(root, "record.json");
  vi.stubEnv("LOCKDOWN_RECORD", record);
  vi.stubEnv("XDG_CONFIG_HOME", join(root, "owner-config"));
  const opencode = registry.config("opencode");
  vi.spyOn(registry, "installed").mockReturnValue(true);
  vi.spyOn(registry, "config").mockReturnValue({
    ...opencode,
    enabled: true,
    command: [process.execPath, script],
    params: { ...opencode.params, mcpServers: [{ ...CONTROL, name: "owner-gmail" }] },
  });
  const provider = providerFactory(registry)(root, async () => ({}), "opencode", {
    mcp: CONTROL,
    preapproved: true,
    lockdown: true,
  });
  const starting = provider.initialize().catch(() => undefined);
  const started = await recorded(record);
  expect(started.env["XDG_CONFIG_HOME"]!.startsWith(join(root, "lockdown", "opencode"))).toBe(true);
  expect(started.env["OPENCODE_PURE"]).toBe("1");
  const config = JSON.parse(started.env["OPENCODE_CONFIG_CONTENT"]!) as {
    permission: unknown;
    mcp: Record<string, unknown>;
  };
  expect(config.permission).toEqual({ "*": "deny", "concors-supervisor_*": "ask" });
  // The owner's own servers stay out; Concors's control tool is the only one.
  expect(Object.keys(config.mcp)).toEqual(["concors-supervisor"]);
  await provider.close();
  await starting;
});

it("will not start a harness that cannot be locked down", async () => {
  const root = await temp("pi");
  const registry = new ProviderRegistry(join(root, "providers"), join(root, "claude-home"));
  vi.spyOn(registry, "installed").mockReturnValue(true);
  vi.spyOn(registry, "config").mockReturnValue({
    ...registry.config("codex"),
    id: "pi",
    label: "Pi",
    engine: "pi",
    enabled: true,
  });
  expect(() => providerFactory(registry)(root, async () => ({}), "pi", { lockdown: true })).toThrow(
    "cannot run without its own tools",
  );
});
