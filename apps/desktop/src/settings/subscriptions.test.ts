import { localSignIns, machineAccount } from "@/agents/machine-account";
import { describe, expect, it } from "vitest";
import type { ProviderStatus } from "@concors/protocol";
import {
  accountName,
  libraryConfig,
  libraryFromProviders,
  libraryFromServer,
  renamedAccountConfig,
  subscriptionConfig,
  subscriptionGroups,
  subscriptionId,
} from "./subscriptions";

const status = (overrides: Partial<ProviderStatus>): ProviderStatus => ({
  id: "claude",
  label: "Claude Code",
  engine: "claude",
  command: ["claude"],
  enabled: true,
  envKeys: [],
  installed: true,
  customized: false,
  canInstall: true,
  installStatus: "idle",
  ...overrides,
});

describe("subscriptionGroups", () => {
  it("pairs each engine's built-in sign-in with its extra subscriptions, oldest first", () => {
    const providers = [
      status({}),
      status({ id: "codex", label: "Codex", engine: "codex", command: ["codex"] }),
      status({ id: "opencode", label: "OpenCode", engine: "opencode", command: ["opencode"] }),
      status({
        id: "claude-work-1",
        label: "Claude — Work",
        subscription: { nickname: "Work" },
      }),
      status({
        id: "claude-personal-1",
        label: "Claude — Personal",
        subscription: { nickname: "Personal" },
      }),
    ];
    const groups = subscriptionGroups(providers);
    expect(groups.map((g) => g.engine)).toEqual(["claude", "codex", "antigravity"]);
    expect(groups[0]?.base?.id).toBe("claude");
    expect(groups[0]?.subscriptions.map((s) => s.id)).toEqual([
      "claude-work-1",
      "claude-personal-1",
    ]);
    expect(groups[1]?.base?.id).toBe("codex");
    expect(groups[1]?.subscriptions).toEqual([]);
  });
  it("never treats a subscription as the built-in account, even with a colliding engine id", () => {
    const groups = subscriptionGroups([
      status({ id: "codex", engine: "codex", subscription: { nickname: "Odd" } }),
    ]);
    expect(groups[1]?.base).toBeUndefined();
    expect(groups[1]?.subscriptions.map((s) => s.id)).toEqual(["codex"]);
  });
});

describe("Google accounts for Antigravity", () => {
  const agy = ["agy", "acp", "--process-per-session"];
  it("are told apart from other ACP agents by being Antigravity's", () => {
    const groups = subscriptionGroups([
      status({ id: "antigravity", label: "Antigravity", engine: "acp", command: agy }),
      status({ id: "copilot", label: "GitHub Copilot", engine: "acp", command: ["copilot"] }),
      status({
        id: "antigravity-work-1",
        label: "Antigravity — Work",
        engine: "acp",
        command: agy,
        subscription: { nickname: "Work" },
      }),
    ]);
    const google = groups.find((group) => group.engine === "antigravity");
    expect(google?.base?.id).toBe("antigravity");
    expect(google?.subscriptions.map((s) => s.id)).toEqual(["antigravity-work-1"]);
    expect(libraryFromProviders(google?.subscriptions ?? [])).toEqual([
      { id: "antigravity-work-1", engine: "antigravity", nickname: "Work" },
    ]);
  });
  it("run Antigravity's own CLI, on its ACP engine, wherever they are installed", () => {
    expect(subscriptionConfig("antigravity", "Work", undefined, "ab12")).toMatchObject({
      id: "antigravity-work-ab12",
      label: "Antigravity — Work",
      engine: "acp",
      command: agy,
      subscription: { nickname: "Work" },
    });
    expect(
      libraryConfig({ id: "antigravity-work-ab12", engine: "antigravity", nickname: "Work" }),
    ).toMatchObject({ engine: "acp", command: agy, subscription: { nickname: "Work" } });
  });
});

describe("subscriptionConfig", () => {
  it("builds a valid provider configuration reusing the base command", () => {
    const config = subscriptionConfig(
      "codex",
      "  Work Account  ",
      { command: ["/opt/bin/codex", "--flag"] },
      "ab12",
    );
    expect(config).toMatchObject({
      id: "codex-work-account-ab12",
      label: "ChatGPT — Work Account",
      engine: "codex",
      command: ["/opt/bin/codex", "--flag"],
      enabled: true,
      subscription: { nickname: "Work Account" },
    });
  });
  it("falls back to the engine binary and survives symbol-only nicknames", () => {
    const config = subscriptionConfig("claude", "工作", undefined, "cd34");
    expect(config.command).toEqual(["claude"]);
    expect(config.id).toBe("claude-cd34");
    expect(subscriptionId("claude", "A".repeat(80), "x")).toHaveLength(
      "claude-".length + 40 + "-x".length,
    );
  });
  it("leaves the visible name unset when it should default to the signed-in email", () => {
    const config = subscriptionConfig("claude", "  ", undefined, "ef56");
    expect(config).toMatchObject({
      id: "claude-account-ef56",
      label: "Claude — Account",
      subscription: { nickname: "Account" },
    });
    expect(config.accountNickname).toBeUndefined();
  });
});

describe("renamedAccountConfig", () => {
  it("renames built-in accounts without changing the provider label", () => {
    const config = renamedAccountConfig(status({}), "Personal");
    expect(config.label).toBe("Claude Code");
    expect(config.accountNickname).toBe("Personal");
    expect(config.subscription).toBeUndefined();
  });

  it("can return to the automatic account identity", () => {
    const config = renamedAccountConfig(status({ accountNickname: "Work" }), undefined);
    expect(config.accountNickname).toBeUndefined();
  });
});

describe("library accounts", () => {
  it("installs on another machine as public account metadata only", () => {
    const config = libraryConfig({
      id: "codex-work",
      engine: "codex",
      nickname: "Work",
      accountNickname: "Day job",
      accountLabel: "me@example.com",
    });
    expect(config).toEqual({
      id: "codex-work",
      engine: "codex",
      label: "ChatGPT — Work",
      command: ["codex"],
      enabled: true,
      accountNickname: "Day job",
      subscription: { nickname: "Work" },
    });
  });

  it("reads a machine's subscriptions, skipping its own sign-ins and other engines", () => {
    expect(
      libraryFromProviders([
        status({}),
        status({ id: "claude-work", subscription: { nickname: "Work" }, active: true }),
        status({
          id: "codex-home",
          engine: "codex",
          accountNickname: "Home",
          subscription: { nickname: "Account" },
        }),
      ]),
    ).toEqual([
      { id: "claude-work", engine: "claude", nickname: "Work" },
      { id: "codex-home", engine: "codex", nickname: "Account", accountNickname: "Home" },
    ]);
  });

  it("reads the control plane's library", () => {
    expect(
      libraryFromServer([
        {
          id: "claude-work",
          engine: "claude",
          nickname: "Work",
          accountNickname: null,
          accountLabel: "me@work.test",
          createdAt: "2026-10-02T00:00:00.000Z",
          updatedAt: "2026-10-02T00:00:00.000Z",
        },
      ]),
    ).toEqual([
      { id: "claude-work", engine: "claude", nickname: "Work", accountLabel: "me@work.test" },
    ]);
  });

  it("names an account by its nickname, this machine's sign-in, the last one seen, then when added", () => {
    const account = { id: "claude-a", engine: "claude", nickname: "Work" } as const;
    expect(accountName({ ...account, accountNickname: "Mine" }, { "claude-a": "a@x" })).toBe(
      "Mine",
    );
    expect(accountName({ ...account, accountLabel: "old@x" }, { "claude-a": "a@x" })).toBe("a@x");
    expect(accountName({ ...account, accountLabel: "old@x" }, {})).toBe("old@x");
    expect(accountName(account, {})).toBe("Work");
    expect(accountName({ ...account, nickname: "Account" }, {})).toBe("Account");
  });
});

describe("accounts for machine bots", () => {
  it("distinguishes local CLI access from saved and assigned accounts", () => {
    const base = status({ active: true });
    const extra = status({ id: "claude-work", subscription: { nickname: "Work" }, active: false });
    const providers = [
      base,
      extra,
      status({ id: "codex", engine: "codex", enabled: false }),
      status({ id: "opencode", engine: "opencode", installed: false }),
    ];
    expect(localSignIns(providers)).toEqual([base]);
    expect(machineAccount(providers, base.id)).toBe(base);
    const assigned = { ...extra, active: true };
    const switched = [{ ...base, active: false }, assigned];
    expect(localSignIns(switched)).toEqual([]);
    expect(machineAccount(switched, base.id)).toBe(assigned);
    expect(machineAccount(switched, "codex")).toBeUndefined();
  });
});
